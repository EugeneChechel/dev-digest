import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { EvalExpectation, EvalRunConfig } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { executor } from '../../db/tx.js';
import type { TxHandle } from '../../platform/unit-of-work.js';
import type { EvalStore } from './ports.js';
import type {
  CaseLatestRecord,
  CaseOutcome,
  CaseSnapshot,
  EvalAgentStats,
  EvalCaseChanges,
  EvalCaseRecord,
  EvalRunRecord,
  NewEvalCase,
  NewEvalRun,
  RunFinish,
  RunResultRecord,
  StoredCaseResult,
} from './types.js';

type CaseRow = typeof t.evalCases.$inferSelect;
type RunRow = typeof t.evalRuns.$inferSelect;
type ResultRow = typeof t.evalRunResults.$inferSelect;

/** Row → domain record. The row type stops here (OA-R2). */
function toCase(row: CaseRow): EvalCaseRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    sourceFindingId: row.sourceFindingId,
    name: row.name,
    notes: row.notes,
    scope: row.scope,
    inputDiff: row.inputDiff,
    prTitle: row.prTitle,
    prBody: row.prBody,
    headSha: row.headSha,
    expectations: row.expectations as EvalExpectation[],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRun(row: RunRow): EvalRunRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    agentId: row.agentId,
    status: row.status,
    error: row.error,
    config: row.config as EvalRunConfig,
    datasetVersion: row.datasetVersion,
    snapshotHash: row.snapshotHash,
    caseCount: row.caseCount,
    casesFinished: row.casesFinished,
    casesPassed: row.casesPassed,
    casesErrored: row.casesErrored,
    recall: row.recall,
    precision: row.precision,
    citationPassRate: row.citationPassRate,
    invalidCitations: row.invalidCitations,
    unlabelled: row.unlabelled,
    costUsd: row.costUsd,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

function toResult(row: ResultRow): RunResultRecord {
  return {
    runId: row.runId,
    position: row.position,
    caseId: row.caseId,
    caseSnapshot: row.caseSnapshot as CaseSnapshot,
    status: row.status,
    passed: row.passed,
    result: (row.result as StoredCaseResult | null) ?? null,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    costUsd: row.costUsd,
    durationMs: row.durationMs,
    error: row.error,
  };
}

const ACTIVE = sql`${t.evalRuns.status} in ('queued','running')`;

/** evals — data access over the eval tables. Methods take an optional `tx` (OA-R3). */
export class EvalsRepository implements EvalStore {
  constructor(private readonly db: Db) {}

  // ---- dataset ------------------------------------------------------------

  async lockSet(workspaceId: string, agentId: string, tx: TxHandle): Promise<number> {
    const ex = executor(this.db, tx);
    await ex.insert(t.evalSets).values({ agentId, workspaceId }).onConflictDoNothing();
    const [row] = await ex
      .select({ v: t.evalSets.datasetVersion })
      .from(t.evalSets)
      .where(eq(t.evalSets.agentId, agentId))
      .for('update');
    return row?.v ?? 0;
  }

  async bumpVersion(agentId: string, now: Date, tx: TxHandle): Promise<number> {
    const [row] = await executor(this.db, tx)
      .update(t.evalSets)
      .set({ datasetVersion: sql`${t.evalSets.datasetVersion} + 1`, updatedAt: now })
      .where(eq(t.evalSets.agentId, agentId))
      .returning({ v: t.evalSets.datasetVersion });
    return row?.v ?? 0;
  }

  async datasetVersion(agentId: string, tx?: TxHandle): Promise<number> {
    const [row] = await executor(this.db, tx)
      .select({ v: t.evalSets.datasetVersion })
      .from(t.evalSets)
      .where(eq(t.evalSets.agentId, agentId));
    return row?.v ?? 0;
  }

  // ---- cases --------------------------------------------------------------

  async insertCase(
    input: NewEvalCase,
    now: Date,
    tx?: TxHandle,
  ): Promise<{ record: EvalCaseRecord } | { conflictId: string | null }> {
    const ex = executor(this.db, tx);
    // ON CONFLICT DO NOTHING (not a caught 23505): a failed statement would abort the transaction.
    const [row] = await ex
      .insert(t.evalCases)
      .values({
        workspaceId: input.workspaceId,
        agentId: input.agentId,
        sourceFindingId: input.sourceFindingId,
        name: input.name,
        notes: input.notes,
        scope: input.scope,
        inputDiff: input.inputDiff,
        prTitle: input.prTitle,
        prBody: input.prBody,
        headSha: input.headSha,
        expectations: input.expectations,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: t.evalCases.sourceFindingId })
      .returning();
    if (row) return { record: toCase(row) };
    // A hand-written case has no source finding, so it cannot hit the unique index.
    if (input.sourceFindingId === null) return { conflictId: null };
    const [existing] = await ex
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(eq(t.evalCases.sourceFindingId, input.sourceFindingId));
    return { conflictId: existing?.id ?? null };
  }

  async updateCase(
    workspaceId: string,
    id: string,
    changes: EvalCaseChanges,
    now: Date,
    tx?: TxHandle,
  ): Promise<EvalCaseRecord | undefined> {
    const [row] = await executor(this.db, tx)
      .update(t.evalCases)
      .set({
        name: changes.name,
        notes: changes.notes,
        expectations: changes.expectations,
        updatedAt: now,
      })
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, id)))
      .returning();
    return row ? toCase(row) : undefined;
  }

  async deleteCase(workspaceId: string, id: string, tx?: TxHandle): Promise<boolean> {
    const rows = await executor(this.db, tx)
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  async getCase(workspaceId: string, id: string, tx?: TxHandle): Promise<EvalCaseRecord | undefined> {
    const [row] = await executor(this.db, tx)
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.id, id)));
    return row ? toCase(row) : undefined;
  }

  async countCases(agentId: string, tx?: TxHandle): Promise<number> {
    const [row] = await executor(this.db, tx)
      .select({ n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(eq(t.evalCases.agentId, agentId));
    return row?.n ?? 0;
  }

  async listCases(agentId: string, tx?: TxHandle): Promise<EvalCaseRecord[]> {
    const rows = await executor(this.db, tx)
      .select()
      .from(t.evalCases)
      .where(eq(t.evalCases.agentId, agentId))
      .orderBy(t.evalCases.createdAt, t.evalCases.id);
    return rows.map(toCase);
  }

  async caseIdByFinding(workspaceId: string, findingId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.sourceFindingId, findingId)));
    return row?.id ?? null;
  }

  async caseIdsByFindings(workspaceId: string, findingIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (findingIds.length === 0) return out;
    const rows = await this.db
      .select({ id: t.evalCases.id, findingId: t.evalCases.sourceFindingId })
      .from(t.evalCases)
      .where(
        and(eq(t.evalCases.workspaceId, workspaceId), inArray(t.evalCases.sourceFindingId, findingIds)),
      );
    for (const r of rows) if (r.findingId) out.set(r.findingId, r.id);
    return out;
  }

  async latestCaseStatuses(caseIds: string[]): Promise<Map<string, CaseLatestRecord>> {
    const out = new Map<string, CaseLatestRecord>();
    if (caseIds.length === 0) return out;
    const rows = await this.db
      .selectDistinctOn([t.evalRunResults.caseId], {
        caseId: t.evalRunResults.caseId,
        runId: t.evalRuns.id,
        status: t.evalRunResults.status,
        passed: t.evalRunResults.passed,
        result: t.evalRunResults.result,
      })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRunResults.runId, t.evalRuns.id))
      .where(
        and(
          inArray(t.evalRunResults.caseId, caseIds),
          eq(t.evalRuns.status, 'done'),
          ne(t.evalRunResults.status, 'pending'),
        ),
      )
      .orderBy(t.evalRunResults.caseId, desc(t.evalRuns.createdAt));
    for (const r of rows) {
      const result = r.result as StoredCaseResult | null;
      out.set(r.caseId, {
        caseId: r.caseId,
        runId: r.runId,
        status: r.status === 'errored' ? 'errored' : 'scored',
        passed: r.passed,
        found: result?.found ?? 0,
        mustFindTotal: result?.must_find_total ?? 0,
        falsePositives: result?.false_positives ?? 0,
      });
    }
    return out;
  }

  // ---- runs ---------------------------------------------------------------

  async activeRun(agentId: string, tx?: TxHandle): Promise<{ id: string } | undefined> {
    const [row] = await executor(this.db, tx)
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.agentId, agentId), ACTIVE));
    return row;
  }

  async insertRunWithSnapshot(
    input: NewEvalRun,
    now: Date,
    tx?: TxHandle,
  ): Promise<{ run: EvalRunRecord } | { conflictId: string | null }> {
    const ex = executor(this.db, tx);
    // The partial unique index allows one active run per agent; a loser gets no row back.
    const [run] = await ex
      .insert(t.evalRuns)
      .values({
        workspaceId: input.workspaceId,
        agentId: input.agentId,
        status: 'queued',
        config: input.config,
        datasetVersion: input.datasetVersion,
        snapshotHash: input.snapshotHash,
        caseCount: input.cases.length,
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (!run) {
      const active = await this.activeRun(input.agentId, tx);
      return { conflictId: active?.id ?? null };
    }
    if (input.cases.length > 0) {
      await ex.insert(t.evalRunResults).values(
        input.cases.map((c, position) => ({
          runId: run.id,
          position,
          caseId: c.case_id,
          caseSnapshot: c,
          status: 'pending' as const,
        })),
      );
    }
    return { run: toRun(run) };
  }

  async markRunning(runId: string, now: Date): Promise<boolean> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ status: 'running', startedAt: now })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'queued')))
      .returning({ id: t.evalRuns.id });
    return rows.length > 0;
  }

  async saveCaseResult(
    runId: string,
    position: number,
    outcome: CaseOutcome,
    tx?: TxHandle,
  ): Promise<void> {
    await executor(this.db, tx)
      .update(t.evalRunResults)
      .set({
        status: outcome.status,
        passed: outcome.passed,
        result: outcome.result,
        tokensIn: outcome.tokensIn,
        tokensOut: outcome.tokensOut,
        costUsd: outcome.costUsd,
        durationMs: outcome.durationMs,
        error: outcome.error,
      })
      .where(and(eq(t.evalRunResults.runId, runId), eq(t.evalRunResults.position, position)));
  }

  async incrementFinished(
    runId: string,
    delta: { passed: boolean; errored: boolean },
    tx?: TxHandle,
  ): Promise<void> {
    await executor(this.db, tx)
      .update(t.evalRuns)
      .set({
        casesFinished: sql`${t.evalRuns.casesFinished} + 1`,
        casesPassed: sql`${t.evalRuns.casesPassed} + ${delta.passed ? 1 : 0}`,
        casesErrored: sql`${t.evalRuns.casesErrored} + ${delta.errored ? 1 : 0}`,
      })
      .where(eq(t.evalRuns.id, runId));
  }

  async finishRun(runId: string, fields: RunFinish, tx?: TxHandle): Promise<void> {
    await executor(this.db, tx)
      .update(t.evalRuns)
      .set({
        status: fields.status,
        error: fields.error,
        recall: fields.recall,
        precision: fields.precision,
        citationPassRate: fields.citationPassRate,
        invalidCitations: fields.invalidCitations,
        unlabelled: fields.unlabelled,
        costUsd: fields.costUsd,
        durationMs: fields.durationMs,
        finishedAt: fields.finishedAt,
      })
      .where(and(eq(t.evalRuns.id, runId), ACTIVE));
  }

  async markRunFailed(workspaceId: string, runId: string, error: string, now: Date): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', error, finishedAt: now })
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.id, runId), ACTIVE));
  }

  async getRun(workspaceId: string, id: string): Promise<EvalRunRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.id, id)));
    return row ? toRun(row) : undefined;
  }

  async listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunRecord[]> {
    const rows = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.agentId, agentId)))
      .orderBy(desc(t.evalRuns.createdAt), desc(t.evalRuns.id))
      .limit(limit);
    return rows.map(toRun);
  }

  async runResults(runId: string): Promise<RunResultRecord[]> {
    const rows = await this.db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(t.evalRunResults.position);
    return rows.map(toResult);
  }

  async latestRunPerAgent(workspaceId: string): Promise<Map<string, EvalRunRecord>> {
    const rows = await this.db
      .selectDistinctOn([t.evalRuns.agentId])
      .from(t.evalRuns)
      .where(eq(t.evalRuns.workspaceId, workspaceId))
      .orderBy(t.evalRuns.agentId, desc(t.evalRuns.createdAt));
    return new Map(rows.map((r) => [r.agentId, toRun(r)]));
  }

  async latestDoneRunPerAgent(workspaceId: string): Promise<Map<string, EvalRunRecord>> {
    const rows = await this.db
      .selectDistinctOn([t.evalRuns.agentId])
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.status, 'done')))
      .orderBy(t.evalRuns.agentId, desc(t.evalRuns.createdAt));
    return new Map(rows.map((r) => [r.agentId, toRun(r)]));
  }

  async recentRuns(workspaceId: string, limit: number): Promise<EvalRunRecord[]> {
    const rows = await this.db
      .select()
      .from(t.evalRuns)
      .where(eq(t.evalRuns.workspaceId, workspaceId))
      .orderBy(desc(t.evalRuns.createdAt), desc(t.evalRuns.id))
      .limit(limit);
    return rows.map(toRun);
  }

  async agentsWithEval(workspaceId: string): Promise<EvalAgentStats[]> {
    const counts = await this.db
      .select({ agentId: t.evalCases.agentId, n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(eq(t.evalCases.workspaceId, workspaceId))
      .groupBy(t.evalCases.agentId);
    const withRuns = await this.db
      .selectDistinct({ agentId: t.evalRuns.agentId })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.workspaceId, workspaceId));
    const sets = await this.db
      .select({ agentId: t.evalSets.agentId, v: t.evalSets.datasetVersion })
      .from(t.evalSets)
      .where(eq(t.evalSets.workspaceId, workspaceId));
    const caseCount = new Map(counts.map((c) => [c.agentId, c.n]));
    const version = new Map(sets.map((s) => [s.agentId, s.v]));
    const ids = new Set([...caseCount.keys(), ...withRuns.map((r) => r.agentId)]);
    return [...ids].map((agentId) => ({
      agentId,
      caseCount: caseCount.get(agentId) ?? 0,
      datasetVersion: version.get(agentId) ?? 0,
    }));
  }

  async reapInterrupted(error: string, now: Date): Promise<number> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', error, finishedAt: now })
      .where(ACTIVE)
      .returning({ id: t.evalRuns.id });
    return rows.length;
  }
}
