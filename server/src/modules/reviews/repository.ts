import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { Finding, ReviewRecord, RunSummary, RunTrace } from '@devdigest/shared';

/**
 * A2 — review data-access. The ONLY layer touching the DB for the review
 * domain. Owns `reviews`, `findings`, and persists the
 * observability rows `agent_runs` + `run_traces` (one trace doc per run).
 * Workspace scoping is enforced via the PR (which carries workspace_id).
 *
 * The query implementations are colocated, split by aggregate, under
 * `./repository/` (review+findings, agent runs, pull/intent). This class
 * composes them so its public API stays identical.
 */

import type { FindingRow, PullRow } from '../../db/rows.js';
export type { FindingRow, PullRow };

export type ReviewRow = typeof t.reviews.$inferSelect;

import * as reviewRepo from './repository/review.repo.js';
import * as runRepo from './repository/run.repo.js';
import * as pullRepo from './repository/pull.repo.js';
import * as multiRepo from './repository/multi-agent.repo.js';
import type { TxHandle } from '../../platform/unit-of-work.js';
import { executor } from '../../db/tx.js';
export type { MultiAgentRunHead, MultiAgentMember } from './repository/multi-agent.repo.js';

export class ReviewRepository {
  constructor(private db: Db) {}

  // ---- PR lookup (workspace-scoped) --------------------------------------

  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined> {
    return pullRepo.getPull(this.db, workspaceId, prId);
  }

  getRepo(repoId: string): Promise<typeof t.repos.$inferSelect | undefined> {
    return pullRepo.getRepo(this.db, repoId);
  }

  getPrFiles(prId: string): Promise<(typeof t.prFiles.$inferSelect)[]> {
    return pullRepo.getPrFiles(this.db, prId);
  }

  // ---- reviews + findings -------------------------------------------------

  insertReview(values: {
    workspaceId: string;
    prId: string;
    agentId: string | null;
    runId: string | null;
    kind: 'summary' | 'review';
    verdict: string | null;
    summary: string | null;
    score: number | null;
    model: string | null;
  }, tx?: TxHandle): Promise<ReviewRow> {
    return reviewRepo.insertReview(executor(this.db, tx), values);
  }

  insertFindings(reviewId: string, findings: Finding[], tx?: TxHandle): Promise<FindingRow[]> {
    return reviewRepo.insertFindings(executor(this.db, tx), reviewId, findings);
  }

  /** Reviews for a PR (newest first), each with its findings. */
  reviewsForPull(prId: string): Promise<{ review: ReviewRow; findings: FindingRow[] }[]> {
    return reviewRepo.reviewsForPull(this.db, prId);
  }

  /** Location anchors of every finding of every review of a PR (Smart Diff). */
  findingAnchorsForPull(prId: string): Promise<{ file: string; start_line: number; dismissed: boolean }[]> {
    return reviewRepo.findingAnchorsForPull(this.db, prId);
  }

  /** The newest `review`-kind review produced by a run, with its findings (workspace-scoped). */
  reviewForRun(
    workspaceId: string,
    runId: string,
    agentName: string | null,
  ): Promise<ReviewRecord | undefined> {
    return reviewRepo.reviewForRun(this.db, workspaceId, runId, agentName);
  }

  getReview(reviewId: string): Promise<ReviewRow | undefined> {
    return reviewRepo.getReview(this.db, reviewId);
  }

  /** In-flight runs for a PR (status='running') — the server-side source of
   *  truth for "which agents are running now". Joined with the agent name. */
  activeRunsForPull(
    workspaceId: string,
    prId: string,
  ): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
    return runRepo.activeRunsForPull(this.db, workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the PR run history. */
  listRunsForPull(workspaceId: string, prId: string): Promise<RunSummary[]> {
    return runRepo.listRunsForPull(this.db, workspaceId, prId);
  }

  /** One run (any status) with its PR id; undefined when unknown or in another workspace. */
  getRunSummary(workspaceId: string, runId: string): Promise<(RunSummary & { pr_id: string | null }) | undefined> {
    return runRepo.getRunSummary(this.db, workspaceId, runId);
  }

  /** Delete one agent run (+ its trace via FK cascade). Workspace-scoped. */
  deleteAgentRun(workspaceId: string, runId: string, tx?: TxHandle): Promise<boolean> {
    return runRepo.deleteAgentRun(executor(this.db, tx), workspaceId, runId);
  }

  /** The multi-agent run of a run: `undefined` = no such run, `null` = ordinary run. */
  multiAgentRunIdOf(workspaceId: string, runId: string, tx?: TxHandle): Promise<string | null | undefined> {
    return runRepo.multiAgentRunIdOf(executor(this.db, tx), workspaceId, runId);
  }

  /** Mark a still-running run as cancelled (no-op if it already finished). */
  cancelRunIfRunning(runId: string): Promise<boolean> {
    return runRepo.cancelRunIfRunning(this.db, runId);
  }

  /** On boot: any run still 'running' is orphaned (its process died / restarted),
   *  so mark it failed. Prevents permanently stuck "running" runs in the UI. */
  reapStaleRunningRuns(): Promise<number> {
    return runRepo.reapStaleRunningRuns(this.db);
  }

  /** Delete a whole review (one agent's run) + its findings (cascade), scoped
   *  to the workspace. Returns false if not found in the workspace. */
  deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return reviewRepo.deleteReview(this.db, workspaceId, reviewId);
  }

  // ---- finding actions ----------------------------------------------------

  getFinding(findingId: string): Promise<FindingRow | undefined> {
    return reviewRepo.getFinding(this.db, findingId);
  }

  /** Resolve workspace_id + pr_id for a finding (via review → pr). */
  findingContext(
    findingId: string,
  ): Promise<{ finding: FindingRow; review: ReviewRow; pull: PullRow } | undefined> {
    return reviewRepo.findingContext(this.db, findingId);
  }

  setFindingAccepted(findingId: string, at: Date | null): Promise<FindingRow | undefined> {
    return reviewRepo.setFindingAccepted(this.db, findingId, at);
  }

  setFindingDismissed(findingId: string, at: Date | null): Promise<FindingRow | undefined> {
    return reviewRepo.setFindingDismissed(this.db, findingId, at);
  }

  // ---- observability: agent_runs + run_traces ----------------------------

  /** Create an agent_runs row in `running` state; returns its id (= the runId). */
  createAgentRun(values: {
    workspaceId: string;
    agentId: string | null;
    prId: string;
    provider: string | null;
    model: string | null;
    roundId?: string | null;
    multiAgentRunId?: string | null;
    agentName?: string | null;
    position?: number | null;
  }, tx?: TxHandle): Promise<string> {
    return runRepo.createAgentRun(executor(this.db, tx), values);
  }

  // ---- multi-agent runs ---------------------------------------------------

  insertMultiAgentRun(
    values: { workspaceId: string; prId: string; headSha: string },
    tx?: TxHandle,
  ): Promise<string> {
    return multiRepo.insertMultiAgentRun(executor(this.db, tx), values);
  }

  /** Lock the multi-agent run row (FOR UPDATE) for the rest of the transaction. */
  lockMultiAgentRun(id: string, tx?: TxHandle): Promise<void> {
    return multiRepo.lockMultiAgentRun(executor(this.db, tx), id);
  }

  deleteMultiAgentRunIfEmpty(id: string, tx?: TxHandle): Promise<void> {
    return multiRepo.deleteMultiAgentRunIfEmpty(executor(this.db, tx), id);
  }

  getMultiAgentRun(workspaceId: string, id: string): Promise<multiRepo.MultiAgentRunHead | undefined> {
    return multiRepo.getMultiAgentRun(this.db, workspaceId, id);
  }

  recentMultiAgentRuns(workspaceId: string, prId: string, limit: number): Promise<multiRepo.MultiAgentRunHead[]> {
    return multiRepo.recentMultiAgentRuns(this.db, workspaceId, prId, limit);
  }

  recentRepoMultiAgentRuns(
    workspaceId: string,
    repoId: string,
    limit: number,
  ): Promise<(multiRepo.MultiAgentRunHead & { prNumber: number; prTitle: string })[]> {
    return multiRepo.recentRepoMultiAgentRuns(this.db, workspaceId, repoId, limit);
  }

  multiAgentMembers(multiAgentRunIds: string[]): Promise<multiRepo.MultiAgentMember[]> {
    return multiRepo.membersOf(this.db, multiAgentRunIds);
  }

  /** The newest review of each run (by run id), with findings. */
  reviewsForRuns(workspaceId: string, runIds: string[]): Promise<Map<string, ReviewRecord>> {
    return multiRepo.reviewsForRuns(this.db, workspaceId, runIds);
  }

  estimateSamples(workspaceId: string) {
    return multiRepo.estimateSamples(this.db, workspaceId);
  }

  /** Finalise a run; false when it is no longer in a status the move is allowed from. */
  completeAgentRun(
    runId: string,
    values: {
      status: 'done' | 'failed' | 'cancelled';
      durationMs: number | null;
      tokensIn: number;
      tokensOut: number;
      costUsd?: number | null;
      findingsCount: number;
      grounding: string;
      /** Review score (0-100); null on failed/cancelled runs. */
      score?: number | null;
      /** Findings that tripped the agent's gate; 0 on failed/cancelled runs. */
      blockers?: number | null;
      /** Failure reason (status='failed') / cancellation note. Null clears it. */
      error?: string | null;
    },
    tx?: TxHandle,
  ): Promise<boolean> {
    return runRepo.completeAgentRun(executor(this.db, tx), runId, values);
  }

  /** Record the head SHA a review ran against (PR-list freshness derivation). */
  markReviewed(prId: string, sha: string, tx?: TxHandle): Promise<void> {
    return pullRepo.markReviewed(executor(this.db, tx), prId, sha);
  }

  /** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
  saveRunTrace(runId: string, trace: RunTrace, tx?: TxHandle): Promise<void> {
    return runRepo.saveRunTrace(executor(this.db, tx), runId, trace);
  }

  getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return runRepo.getRunTrace(this.db, runId);
  }
}
