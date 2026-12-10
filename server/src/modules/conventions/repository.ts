import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { ConventionCandidateStatus } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { executor } from '../../db/tx.js';
import type { TxHandle } from '../../platform/unit-of-work.js';
import { emptyDropCounts } from './domain/grounding.js';
import type { ConventionsStore } from './ports.js';
import type {
  CandidateChanges,
  CandidateRecord,
  ClaimScanInput,
  DropCounts,
  GroundedCandidate,
  KnownCandidate,
  ScanClaim,
  ScanFinish,
  ScanRecord,
} from './types.js';

type CandidateRow = typeof t.conventions.$inferSelect;
type ScanRow = typeof t.conventionScans.$inferSelect;

/** Row (+ joined skill name) → domain record. Infrastructure-side mapper: row types stop here (OA-D2). */
function toCandidate(row: CandidateRow, skillName: string | null): CandidateRecord {
  return {
    id: row.id,
    repoId: row.repoId ?? '',
    rule: row.rule,
    category: row.category,
    evidencePath: row.evidencePath ?? '',
    evidenceStartLine: row.evidenceStartLine,
    evidenceEndLine: row.evidenceEndLine,
    evidenceSnippet: row.evidenceSnippet ?? '',
    confidence: row.confidence ?? 0,
    status: row.status,
    edited: row.edited,
    skill: row.skillId && skillName !== null ? { id: row.skillId, name: skillName } : null,
  };
}

function toScan(row: ScanRow): ScanRecord {
  const dropped: DropCounts = { ...emptyDropCounts() };
  for (const key of Object.keys(dropped) as (keyof DropCounts)[]) {
    const v = row.dropped?.[key];
    if (typeof v === 'number') dropped[key] = v;
  }
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    sha: row.sha,
    sampledFiles: row.sampledFiles ?? 0,
    skippedFiles: row.skippedFiles ?? 0,
    indexStatus: row.indexStatus,
    proposed: row.proposed ?? 0,
    kept: row.kept ?? 0,
    dropped,
    error: row.error,
    provider: row.provider,
    model: row.model,
    llmCalls: row.llmCalls === 1 ? 1 : 0,
    tokensIn: row.tokensIn ?? 0,
    tokensOut: row.tokensOut ?? 0,
    costUsd: row.costUsd,
  };
}

function finishSet(f: ScanFinish): Partial<typeof t.conventionScans.$inferInsert> {
  return {
    status: f.status,
    finishedAt: f.finishedAt,
    sha: f.sha,
    sampledFiles: f.sampledFiles,
    skippedFiles: f.skippedFiles,
    indexStatus: f.indexStatus,
    proposed: f.proposed,
    kept: f.kept,
    dropped: f.dropped,
    error: f.error,
    provider: f.provider,
    model: f.model,
    llmCalls: f.llmCalls,
    tokensIn: f.tokensIn,
    tokensOut: f.tokensOut,
    costUsd: f.costUsd,
  };
}

/**
 * conventions — data access for `conventions` and `convention_scans` (owned by
 * this module). `skills` is only read (LEFT JOIN for the skill name); the skills
 * module writes it.
 */
export class ConventionsRepository implements ConventionsStore {
  constructor(private readonly db: Db) {}

  private selectCandidates(db: Db | ReturnType<typeof executor>) {
    return db
      .select({ row: t.conventions, skillName: t.skills.name })
      .from(t.conventions)
      .leftJoin(t.skills, eq(t.conventions.skillId, t.skills.id));
  }

  async listCandidates(repoId: string): Promise<CandidateRecord[]> {
    const rows = await this.selectCandidates(this.db)
      .where(eq(t.conventions.repoId, repoId))
      .orderBy(sql`${t.conventions.confidence} desc nulls last`, asc(t.conventions.rule));
    return rows.map((r) => toCandidate(r.row, r.skillName));
  }

  async findCandidate(repoId: string, id: string): Promise<CandidateRecord | undefined> {
    const [r] = await this.selectCandidates(this.db)
      .where(and(eq(t.conventions.repoId, repoId), eq(t.conventions.id, id)))
      .limit(1);
    return r ? toCandidate(r.row, r.skillName) : undefined;
  }

  async updateCandidate(
    repoId: string,
    id: string,
    changes: CandidateChanges,
  ): Promise<CandidateRecord | undefined> {
    const set: Partial<typeof t.conventions.$inferInsert> = {};
    if (changes.status !== undefined) set.status = changes.status;
    if (changes.rule !== undefined) set.rule = changes.rule;
    if (changes.edited !== undefined) set.edited = changes.edited;
    if (Object.keys(set).length > 0) {
      const updated = await this.db
        .update(t.conventions)
        .set(set)
        .where(and(eq(t.conventions.repoId, repoId), eq(t.conventions.id, id)))
        .returning({ id: t.conventions.id });
      if (updated.length === 0) return undefined;
    }
    return this.findCandidate(repoId, id);
  }

  async bulkSetStatus(
    repoId: string,
    from: ConventionCandidateStatus,
    to: ConventionCandidateStatus,
    opts: { onlyWithoutSkill?: boolean } = {},
  ): Promise<void> {
    await this.db
      .update(t.conventions)
      .set({ status: to })
      .where(
        and(
          eq(t.conventions.repoId, repoId),
          eq(t.conventions.status, from),
          opts.onlyWithoutSkill ? isNull(t.conventions.skillId) : undefined,
        ),
      );
  }

  async knownRules(repoId: string, tx?: TxHandle): Promise<KnownCandidate[]> {
    const ex = executor(this.db, tx);
    if (tx) {
      await ex.select({ id: t.conventions.id }).from(t.conventions).where(eq(t.conventions.repoId, repoId)).for('update');
    }
    const rows = await ex
      .select({
        rule: t.conventions.rule,
        confidence: t.conventions.confidence,
        evidencePath: t.conventions.evidencePath,
        evidenceStartLine: t.conventions.evidenceStartLine,
        evidenceEndLine: t.conventions.evidenceEndLine,
      })
      .from(t.conventions)
      .where(and(eq(t.conventions.repoId, repoId), inArray(t.conventions.status, ['accepted', 'rejected'])));
    return rows;
  }

  async findAccepted(repoId: string, ids: string[], tx?: TxHandle): Promise<CandidateRecord[]> {
    if (ids.length === 0) return [];
    const rows = await this.selectCandidates(executor(this.db, tx)).where(
      and(
        eq(t.conventions.repoId, repoId),
        eq(t.conventions.status, 'accepted'),
        inArray(t.conventions.id, ids),
      ),
    );
    return rows.map((r) => toCandidate(r.row, r.skillName));
  }

  async setSkill(repoId: string, ids: string[], skillId: string, tx?: TxHandle): Promise<void> {
    if (ids.length === 0) return;
    await executor(this.db, tx)
      .update(t.conventions)
      .set({ skillId })
      .where(and(eq(t.conventions.repoId, repoId), inArray(t.conventions.id, ids)));
  }

  async latestScan(repoId: string): Promise<ScanRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(t.conventionScans)
      .where(eq(t.conventionScans.repoId, repoId))
      .orderBy(desc(t.conventionScans.startedAt))
      .limit(1);
    return row ? toScan(row) : undefined;
  }

  async lastDoneSha(repoId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ sha: t.conventionScans.sha })
      .from(t.conventionScans)
      .where(and(eq(t.conventionScans.repoId, repoId), eq(t.conventionScans.status, 'done')))
      .orderBy(desc(t.conventionScans.startedAt))
      .limit(1);
    return row?.sha ?? null;
  }

  /** In the caller's transaction (tx): stale `running` rows become `failed/scan_interrupted`, then the partial unique index decides the winner. */
  async claimScan(input: ClaimScanInput, now: Date, staleBefore: Date, tx?: TxHandle): Promise<ScanClaim> {
    const ex = executor(this.db, tx);
    await ex
      .update(t.conventionScans)
      .set({ status: 'failed', error: 'scan_interrupted', finishedAt: now })
      .where(
        and(
          eq(t.conventionScans.repoId, input.repoId),
          eq(t.conventionScans.status, 'running'),
          sql`${t.conventionScans.startedAt} < ${staleBefore.toISOString()}::timestamptz`,
        ),
      );
    const [inserted] = await ex
      .insert(t.conventionScans)
      .values({
        workspaceId: input.workspaceId,
        repoId: input.repoId,
        status: 'running',
        startedAt: now,
        provider: input.provider,
        model: input.model,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) return { claimed: toScan(inserted) };
    const [live] = await ex
      .select()
      .from(t.conventionScans)
      .where(and(eq(t.conventionScans.repoId, input.repoId), eq(t.conventionScans.status, 'running')))
      .limit(1);
    if (!live) throw new Error('convention scan claim lost without a running row');
    return { running: toScan(live) };
  }

  async completeScan(
    scanId: string,
    fields: ScanFinish,
    kept: GroundedCandidate[],
    tx?: TxHandle,
  ): Promise<boolean> {
    const ex = executor(this.db, tx);
    const [scan] = await ex
      .update(t.conventionScans)
      .set(finishSet(fields))
      .where(and(eq(t.conventionScans.id, scanId), eq(t.conventionScans.status, 'running')))
      .returning({ workspaceId: t.conventionScans.workspaceId, repoId: t.conventionScans.repoId });
    if (!scan) return false;
    await ex
      .delete(t.conventions)
      .where(and(eq(t.conventions.repoId, scan.repoId), eq(t.conventions.status, 'pending')));
    if (kept.length > 0) {
      await ex.insert(t.conventions).values(
        kept.map((c) => ({
          workspaceId: scan.workspaceId,
          repoId: scan.repoId,
          rule: c.rule,
          category: c.category,
          evidencePath: c.evidencePath,
          evidenceStartLine: c.evidenceStartLine,
          evidenceEndLine: c.evidenceEndLine,
          evidenceSnippet: c.evidenceSnippet,
          confidence: c.confidence,
          status: 'pending' as const,
        })),
      );
    }
    return true;
  }

  async failScan(scanId: string, fields: ScanFinish): Promise<boolean> {
    const rows = await this.db
      .update(t.conventionScans)
      .set(finishSet(fields))
      .where(and(eq(t.conventionScans.id, scanId), eq(t.conventionScans.status, 'running')))
      .returning({ id: t.conventionScans.id });
    return rows.length > 0;
  }
}
