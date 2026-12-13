import type { Finding } from '@devdigest/shared';
import type { ReviewRepository } from '../modules/reviews/repository.js';
import type { AgentsRepository } from '../modules/agents/repository.js';
import { findingRowToDto } from '../modules/reviews/helpers.js';
import { loadDiff } from '../modules/reviews/diff-loader.js';
import type { AgentEvalSource, FindingSource, PrDiffSource } from '../modules/evals/ports.js';
import type { AgentEvalView } from '../modules/evals/types.js';
import { NotFoundError } from './errors.js';
import type { Container } from './container.js';

/**
 * Composition-root adapters of the evals module's read ports (OA-B1/OA-C1):
 * the evals module never imports the reviews or agents modules; these thin
 * wrappers do, and only the container builds them.
 */

/** Findings facade over the review repository. */
export function reviewsFindingSource(reviews: ReviewRepository): FindingSource {
  return {
    async findingView(findingId) {
      const ctx = await reviews.findingContext(findingId);
      if (!ctx) return undefined;
      const dto = findingRowToDto(ctx.finding);
      const finding: Finding = {
        id: dto.id,
        severity: dto.severity,
        category: dto.category,
        title: dto.title,
        file: dto.file,
        start_line: dto.start_line,
        end_line: dto.end_line,
        rationale: dto.rationale,
        suggestion: dto.suggestion,
        confidence: dto.confidence,
        kind: dto.kind,
        trifecta_components: dto.trifecta_components,
        evidence: dto.evidence,
      };
      return {
        finding,
        decision: ctx.finding.acceptedAt ? 'accepted' : ctx.finding.dismissedAt ? 'dismissed' : 'undecided',
        agentId: ctx.review.agentId,
        workspaceId: ctx.pull.workspaceId,
        pr: { id: ctx.pull.id, title: ctx.pull.title, body: ctx.pull.body, headSha: ctx.pull.headSha },
      };
    },
  };
}

/** The raw PR diff exactly as a review run loads it. */
export function reviewsPrDiffSource(container: Container, reviews: ReviewRepository): PrDiffSource {
  return {
    async rawDiff(workspaceId, prId) {
      const pull = await reviews.getPull(workspaceId, prId);
      if (!pull) throw new NotFoundError('Pull request not found');
      const repo = await reviews.getRepo(pull.repoId);
      if (!repo) throw new NotFoundError('Repo not found');
      return (await loadDiff(container, reviews, workspaceId, pull, repo)).raw;
    },
  };
}

type AgentRow = NonNullable<Awaited<ReturnType<AgentsRepository['getById']>>>;

function toAgentView(row: AgentRow): AgentEvalView {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    model: row.model,
    systemPrompt: row.systemPrompt,
    strategy: row.strategy,
    version: row.version,
    enabled: row.enabled,
  };
}

/** Agent config and linked skills over the agents repository (read only). */
export function agentsEvalSource(agents: AgentsRepository): AgentEvalSource {
  return {
    async getAgent(workspaceId, agentId, tx) {
      const row = await agents.getById(workspaceId, agentId, tx);
      return row ? toAgentView(row) : undefined;
    },
    async linkedSkills(agentId, tx) {
      const links = await agents.linkedSkills(agentId, tx);
      return links.map(({ skill }) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        body: skill.body,
        version: skill.version,
        enabled: skill.enabled,
      }));
    },
    async listAgents(workspaceId) {
      return (await agents.list(workspaceId)).map(toAgentView);
    },
  };
}
