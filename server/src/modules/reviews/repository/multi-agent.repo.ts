import { and, asc, desc, eq, inArray, lte, notExists, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../../db/tx.js';
import * as t from '../../../db/schema.js';
import type { ReviewRecord } from '@devdigest/shared';
import { reviewToDto, toReviewRecord } from '../helpers.js';
import { ESTIMATE_SAMPLE_SIZE } from '../constants.js';

/** A multi-agent run as stored (no rows leave this file). */
export interface MultiAgentRunHead {
  id: string;
  prId: string;
  ranAt: Date;
  headSha: string;
}

/** One run of a multi-agent run, in launch order. */
export interface MultiAgentMember {
  runId: string;
  multiAgentRunId: string;
  agentId: string | null;
  agentName: string | null;
  provider: string | null;
  model: string | null;
  status: string | null;
  error: string | null;
  durationMs: number | null;
  costUsd: number | null;
  score: number | null;
  position: number | null;
}

// ---- writes (run inside the caller's transaction) -------------------------

export async function insertMultiAgentRun(
  db: DbOrTx,
  values: { workspaceId: string; prId: string; headSha: string },
): Promise<string> {
  const [row] = await db.insert(t.multiAgentRuns).values(values).returning({ id: t.multiAgentRuns.id });
  return row!.id;
}

/** Lock the multi-agent run row so concurrent deletes of its runs serialise. */
export async function lockMultiAgentRun(db: DbOrTx, id: string): Promise<void> {
  await db.select({ id: t.multiAgentRuns.id }).from(t.multiAgentRuns).where(eq(t.multiAgentRuns.id, id)).for('update');
}

/** Delete the multi-agent run when none of its runs is left. */
export async function deleteMultiAgentRunIfEmpty(db: DbOrTx, id: string): Promise<void> {
  await db.delete(t.multiAgentRuns).where(
    and(
      eq(t.multiAgentRuns.id, id),
      notExists(
        db.select({ one: sql`1` }).from(t.agentRuns).where(eq(t.agentRuns.multiAgentRunId, id)),
      ),
    ),
  );
}

// ---- reads ----------------------------------------------------------------

export async function getMultiAgentRun(
  db: DbOrTx,
  workspaceId: string,
  id: string,
): Promise<MultiAgentRunHead | undefined> {
  const [row] = await db
    .select()
    .from(t.multiAgentRuns)
    .where(and(eq(t.multiAgentRuns.id, id), eq(t.multiAgentRuns.workspaceId, workspaceId)));
  return row && { id: row.id, prId: row.prId, ranAt: row.ranAt, headSha: row.headSha };
}

/** The newest multi-agent runs of a PR (workspace-scoped), newest first. */
export async function recentMultiAgentRuns(
  db: DbOrTx,
  workspaceId: string,
  prId: string,
  limit: number,
): Promise<MultiAgentRunHead[]> {
  const rows = await db
    .select()
    .from(t.multiAgentRuns)
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)))
    .orderBy(desc(t.multiAgentRuns.ranAt))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, prId: r.prId, ranAt: r.ranAt, headSha: r.headSha }));
}

/** The newest multi-agent runs across a repo's PRs (workspace-scoped), newest first. */
export async function recentRepoMultiAgentRuns(
  db: DbOrTx,
  workspaceId: string,
  repoId: string,
  limit: number,
): Promise<(MultiAgentRunHead & { prNumber: number; prTitle: string })[]> {
  const rows = await db
    .select({ run: t.multiAgentRuns, prNumber: t.pullRequests.number, prTitle: t.pullRequests.title })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.pullRequests.repoId, repoId)))
    .orderBy(desc(t.multiAgentRuns.ranAt))
    .limit(limit);
  return rows.map(({ run: r, prNumber, prTitle }) => ({
    id: r.id,
    prId: r.prId,
    ranAt: r.ranAt,
    headSha: r.headSha,
    prNumber,
    prTitle,
  }));
}

/** Runs of the given multi-agent runs, in launch order. */
export async function membersOf(db: DbOrTx, multiAgentRunIds: string[]): Promise<MultiAgentMember[]> {
  if (multiAgentRunIds.length === 0) return [];
  const rows = await db
    .select()
    .from(t.agentRuns)
    .where(inArray(t.agentRuns.multiAgentRunId, multiAgentRunIds))
    .orderBy(asc(t.agentRuns.position), asc(t.agentRuns.ranAt));
  return rows.map((r) => ({
    runId: r.id,
    multiAgentRunId: r.multiAgentRunId!,
    agentId: r.agentId,
    agentName: r.agentName,
    provider: r.provider,
    model: r.model,
    status: r.status,
    error: r.error,
    durationMs: r.durationMs,
    costUsd: r.costUsd,
    score: r.score,
    position: r.position,
  }));
}

/** The newest `review`-kind review of each run, with its findings (eval case ids not set). */
export async function reviewsForRuns(
  db: DbOrTx,
  workspaceId: string,
  runIds: string[],
): Promise<Map<string, ReviewRecord>> {
  const out = new Map<string, ReviewRecord>();
  if (runIds.length === 0) return out;
  const reviews = await db
    .select()
    .from(t.reviews)
    .where(
      and(
        inArray(t.reviews.runId, runIds),
        eq(t.reviews.workspaceId, workspaceId),
        eq(t.reviews.kind, 'review'),
      ),
    )
    .orderBy(desc(t.reviews.createdAt));
  const newest = reviews.filter((r, i) => reviews.findIndex((o) => o.runId === r.runId) === i);
  if (newest.length === 0) return out;
  const findings = await db
    .select()
    .from(t.findings)
    .where(inArray(t.findings.reviewId, newest.map((r) => r.id)));
  for (const review of newest) {
    out.set(
      review.runId!,
      toReviewRecord(
        reviewToDto(
          review,
          findings.filter((f) => f.reviewId === review.id),
          null,
        ),
      ),
    );
  }
  return out;
}

/**
 * The newest `done` runs of each agent of the workspace that used the agent's
 * current provider and model: one window query, `ESTIMATE_SAMPLE_SIZE` per agent.
 */
export async function estimateSamples(
  db: DbOrTx,
  workspaceId: string,
): Promise<{ agentId: string; durationMs: number | null; costUsd: number | null }[]> {
  const ranked = db
    .select({
      agentId: t.agentRuns.agentId,
      durationMs: t.agentRuns.durationMs,
      costUsd: t.agentRuns.costUsd,
      rn: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc)`.as('rn'),
    })
    .from(t.agentRuns)
    .innerJoin(
      t.agents,
      and(
        eq(t.agents.id, t.agentRuns.agentId),
        eq(t.agents.provider, t.agentRuns.provider),
        eq(t.agents.model, t.agentRuns.model),
      ),
    )
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agentRuns.status, 'done')))
    .as('ranked');
  const rows = await db.select().from(ranked).where(lte(ranked.rn, ESTIMATE_SAMPLE_SIZE));
  return rows.map((r) => ({ agentId: r.agentId!, durationMs: r.durationMs, costUsd: r.costUsd }));
}
