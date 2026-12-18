import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import type {
  AgentColumn,
  AgentRunEstimate,
  FindingActionKind,
  FindingRecord,
  MultiAgentRun,
  MultiAgentRunSummary,
  RunEventKind,
  RunResult,
  RunTrace,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import { ReviewRepository } from './repository.js';
import { type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { reviewToDto } from './helpers.js';
import {
  buildConflicts,
  compareFindings,
  deriveMultiRunStatus,
  estimateFromRuns,
  summarizeColumns,
  toColumnStatus,
} from './domain/multi-agent.js';
import { MULTI_AGENT_HISTORY_LIMIT, REPO_MULTI_AGENT_HISTORY_LIMIT } from './constants.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over container.runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
/** Collaborators wired in the composition root (OA-A2). */
export interface ReviewServiceDeps {
  /** finding id → eval case id, for the findings that became eval cases. */
  caseIdsForFindings: (workspaceId: string, findingIds: string[]) => Promise<Map<string, string>>;
}

export class ReviewService {
  private repo: ReviewRepository;
  private agents: Container['agentsRepo'];
  private executor: ReviewRunExecutor;

  constructor(
    private container: Container,
    private deps: ReviewServiceDeps,
  ) {
    this.repo = new ReviewRepository(container.db);
    this.agents = container.agentsRepo;
    this.executor = new ReviewRunExecutor(container, this.repo, this.agents);
  }

  // ===========================================================================
  // Run a review for one or all enabled agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents to run. `agentIds` → exactly those agents in list order
   * (disabled ones allowed; an unknown one is a 404); `all` → all enabled agents;
   * else a single agent. Every check happens here, before anything is stored.
   */
  async resolveTargets(
    workspaceId: string,
    opts: { agentId?: string; all?: boolean; agentIds?: string[] },
  ): Promise<AgentRow[]> {
    if (opts.agentIds) {
      const targets: AgentRow[] = [];
      for (const id of opts.agentIds) {
        const agent = await this.agents.getById(workspaceId, id);
        if (!agent) throw new NotFoundError('Agent not found');
        targets.push(agent);
      }
      return targets;
    }
    if (opts.all) return this.agents.listEnabled(workspaceId);
    if (opts.agentId) {
      const agent = await this.agents.getById(workspaceId, opts.agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      return [agent];
    }
    throw new AppError('invalid_run_request', 'Provide agentId or all:true', 400);
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    // One transaction: lock the multi-agent run first so two concurrent deletes of its
    // last runs serialise, then drop the multi-agent run once no run is left.
    return this.container.uow.run(async (tx) => {
      const multiId = await this.repo.multiAgentRunIdOf(workspaceId, runId, tx);
      if (multiId === undefined) return false;
      if (multiId) await this.repo.lockMultiAgentRun(multiId, tx);
      const deleted = await this.repo.deleteAgentRun(workspaceId, runId, tx);
      if (multiId) await this.repo.deleteMultiAgentRunIfEmpty(multiId, tx);
      return deleted;
    });
  }

  /**
   * Cancel an in-flight run. Sets the flag a live runner checks at its next
   * checkpoint, then marks the DB row cancelled — so cancel also works for
   * ORPHANED runs (whose background process died on a server restart). Only the
   * call that actually changed the row announces it and completes the bus; a run
   * that already finished is left alone.
   */
  async cancelRun(runId: string): Promise<void> {
    this.container.runBus.cancel(runId);
    const updated = await this.repo.cancelRunIfRunning(runId);
    if (!updated) return;
    this.publish(runId, 'info', 'Cancellation requested — stopping…');
    this.container.runBus.complete(runId);
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Run a review for each target agent. Each agent gets its own runId
   * (= agent_runs.id) created up-front so the SSE route can be subscribed
   * before/while the run progresses. A partial failure in one agent does not
   * abort the others.
   */
  async runReview(
    workspaceId: string,
    prId: string,
    targets: AgentRow[],
    logger?: Logger,
  ): Promise<{
    runs: { run_id: string; agent_id: string; agent_name: string }[];
    reviews: ReviewDto[];
    multi_agent_run_id: string | null;
  }> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    // Create the agent_run rows up front so a runId is available IMMEDIATELY —
    // the client persists these in global state and subscribes to the SSE
    // stream. The actual (slow) review runs in the background below.
    // One round = all runs of this request; the PR list shows the latest round's cost.
    const roundId = randomUUID();
    // All rows of the request (the multi-agent run, when there are 2+ agents) are
    // stored in ONE transaction: a failure leaves nothing behind.
    const { multiAgentRunId, runs, jobs } = await this.container.uow.run(async (tx) => {
      const multiAgentRunId =
        targets.length >= 2
          ? await this.repo.insertMultiAgentRun({ workspaceId, prId, headSha: pull.headSha }, tx)
          : null;
      const runs: { run_id: string; agent_id: string; agent_name: string }[] = [];
      const jobs: { agent: AgentRow; runId: string }[] = [];
      for (const [position, agent] of targets.entries()) {
        const runId = await this.repo.createAgentRun(
          {
            workspaceId,
            agentId: agent.id,
            prId,
            provider: agent.provider,
            model: agent.model,
            roundId,
            multiAgentRunId,
            agentName: agent.name,
            position,
          },
          tx,
        );
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      }
      return { multiAgentRunId, runs, jobs };
    });

    // Fire-and-forget: the HTTP response returns now with the runIds; reviews
    // are persisted as each agent finishes and the client refetches on SSE done.
    void this.executor.executeRuns(workspaceId, pull, repo, jobs, logger, multiAgentRunId).catch((err) => {
      logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
    });

    return { runs, reviews: [], multi_agent_run_id: multiAgentRunId };
  }

  private publish(runId: string, kind: RunEventKind, msg: string, data?: unknown) {
    return this.container.runBus.publish(runId, kind, msg, data);
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    // One lookup for every finding of the PR (AC-23); the evals facade owns the case table.
    const caseIds = await this.deps.caseIdsForFindings(
      workspaceId,
      rows.flatMap(({ findings }) => findings.map((f) => f.id)),
    );
    return rows.map(({ review, findings }) => {
      const dto = reviewToDto(review, findings, review.agentId ? names.get(review.agentId) : null);
      for (const f of dto.findings) f.eval_case_id = caseIds.get(f.id) ?? null;
      return dto;
    });
  }

  /** One run (any status) + the review it produced (null while running / on failure). */
  async getRunResult(workspaceId: string, runId: string): Promise<RunResult> {
    const run = await this.repo.getRunSummary(workspaceId, runId);
    if (!run) throw new NotFoundError('Run not found');
    const review = (await this.repo.reviewForRun(workspaceId, runId, run.agent_name)) ?? null;
    return { run, review };
  }

  /** One multi-agent run: columns in launch order, totals, finding groups, staleness. */
  async getMultiAgentRun(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const head = await this.repo.getMultiAgentRun(workspaceId, id);
    if (!head) throw new NotFoundError('Multi-agent run not found');
    const pull = await this.repo.getPull(workspaceId, head.prId);
    if (!pull) throw new NotFoundError('Multi-agent run not found');

    const members = await this.repo.multiAgentMembers([id]);
    const reviews = await this.repo.reviewsForRuns(
      workspaceId,
      members.map((m) => m.runId),
    );
    // One lookup for every finding of the run (the evals facade owns the case table).
    const caseIds = await this.deps.caseIdsForFindings(
      workspaceId,
      [...reviews.values()].flatMap((r) => r.findings.map((f) => f.id)),
    );

    const columns: AgentColumn[] = members.map((m) => {
      const review = reviews.get(m.runId);
      const findings: FindingRecord[] = (review?.findings ?? [])
        .map((f) => ({ ...f, eval_case_id: caseIds.get(f.id) ?? null }))
        .sort(compareFindings);
      return {
        run_id: m.runId,
        agent_id: m.agentId,
        agent_name: m.agentName ?? 'Unknown agent',
        provider: m.provider,
        model: m.model,
        status: toColumnStatus(m.status),
        verdict: review?.verdict ?? null,
        score: m.score ?? review?.score ?? null,
        summary: review?.summary ?? null,
        duration_ms: m.durationMs,
        cost_usd: m.costUsd,
        error: m.error,
        findings,
      };
    });

    const status = deriveMultiRunStatus(columns.map((c) => c.status));
    const conflicts = buildConflicts(
      columns.map((c) => ({
        run_id: c.run_id,
        agent_id: c.agent_id,
        agent_name: c.agent_name,
        has_review: reviews.has(c.run_id),
        findings: c.findings,
      })),
      status === 'running',
    );
    return {
      id: head.id,
      pr_id: head.prId,
      pr_number: pull.number,
      ran_at: head.ranAt.toISOString(),
      status,
      head_sha: head.headSha,
      stale: pull.headSha !== head.headSha,
      agent_count: columns.length,
      ...summarizeColumns(columns),
      columns,
      conflicts,
    };
  }

  /** The newest multi-agent runs of a PR (up to 5), newest first. */
  async listMultiAgentRuns(workspaceId: string, prId: string): Promise<MultiAgentRunSummary[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const heads = await this.repo.recentMultiAgentRuns(workspaceId, prId, MULTI_AGENT_HISTORY_LIMIT);
    return this.summarizeMultiAgentRuns(heads);
  }

  /** The newest multi-agent runs across a repo's PRs (up to 10), newest first, with their PR. */
  async listRepoMultiAgentRuns(workspaceId: string, repoId: string): Promise<MultiAgentRunSummary[]> {
    const heads = await this.repo.recentRepoMultiAgentRuns(workspaceId, repoId, REPO_MULTI_AGENT_HISTORY_LIMIT);
    const summaries = await this.summarizeMultiAgentRuns(heads);
    return summaries.map((s, i) => ({ ...s, pr_number: heads[i]!.prNumber, pr_title: heads[i]!.prTitle }));
  }

  private async summarizeMultiAgentRuns(heads: { id: string; ranAt: Date }[]): Promise<MultiAgentRunSummary[]> {
    const members = await this.repo.multiAgentMembers(heads.map((h) => h.id));
    return heads.map((h) => {
      const own = members.filter((m) => m.multiAgentRunId === h.id);
      const columns = own.map((m) => ({
        status: toColumnStatus(m.status),
        duration_ms: m.durationMs,
        cost_usd: m.costUsd,
      }));
      const { total_duration_ms, total_cost_usd } = summarizeColumns(columns);
      return {
        id: h.id,
        ran_at: h.ranAt.toISOString(),
        status: deriveMultiRunStatus(columns.map((c) => c.status)),
        agent_names: own.map((m) => m.agentName ?? 'Unknown agent'),
        total_duration_ms,
        total_cost_usd,
      };
    });
  }

  /** Duration and cost estimate for every agent of the workspace (no model call). */
  async runEstimates(workspaceId: string): Promise<AgentRunEstimate[]> {
    const [agents, samples] = await Promise.all([
      this.agents.list(workspaceId),
      this.repo.estimateSamples(workspaceId),
    ]);
    return agents.map((a) => ({
      agent_id: a.id,
      ...estimateFromRuns(
        samples
          .filter((s) => s.agentId === a.id)
          .map((s) => ({ duration_ms: s.durationMs, cost_usd: s.costUsd })),
      ),
    }));
  }

  async getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return this.repo.getRunTrace(runId);
  }
}
