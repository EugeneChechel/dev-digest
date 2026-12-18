import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Verdict } from '@devdigest/shared';
import type { CiRun } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { executor } from '../../db/tx.js';
import type { TxHandle } from '../../platform/unit-of-work.js';
import { toRunStatus } from './helpers.js';
import type { CiStore } from './ports.js';
import type { CiInstallationRecord, CiRepo, CiRunInsert, CiSearchRow } from './types.js';

type InstallationRow = typeof t.ciInstallations.$inferSelect;

function toInstallation(
  row: InstallationRow,
  last: { status: string | null; findingsCount: number | null; ranAt: Date } | undefined,
): CiInstallationRecord {
  return {
    id: row.id,
    agentId: row.agentId,
    repo: row.repo,
    targetType: row.targetType,
    slug: row.slug,
    workflowVersion: row.workflowVersion,
    installedAt: row.installedAt,
    lastRunStatus: last ? toRunStatus(last.status, last.findingsCount) : null,
    lastRunAt: last?.ranAt ?? null,
  };
}

/** ci — data access over `ci_installations`, `ci_runs` and the `agent_runs` they extend. */
export class CiRepository implements CiStore {
  constructor(private readonly db: Db) {}

  async findRepo(workspaceId: string, fullName: string): Promise<CiRepo | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, owner: t.repos.owner, name: t.repos.name, fullName: t.repos.fullName })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)));
    return row;
  }

  async listInstallations(
    workspaceId: string,
    filter: { agentId?: string; repo?: string },
  ): Promise<CiInstallationRecord[]> {
    const rows = await this.db
      .select({ inst: t.ciInstallations })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.ciInstallations.agentId, t.agents.id))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          filter.agentId ? eq(t.ciInstallations.agentId, filter.agentId) : undefined,
          filter.repo ? eq(t.ciInstallations.repo, filter.repo) : undefined,
        ),
      )
      .orderBy(desc(t.ciInstallations.installedAt));
    if (rows.length === 0) return [];

    // Latest run per installation: one row each, newest first within the installation.
    const lastRuns = await this.db
      .selectDistinctOn([t.ciRuns.ciInstallationId], {
        installationId: t.ciRuns.ciInstallationId,
        status: t.agentRuns.status,
        findingsCount: t.agentRuns.findingsCount,
        ranAt: t.agentRuns.ranAt,
      })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .where(
        inArray(
          t.ciRuns.ciInstallationId,
          rows.map((r) => r.inst.id),
        ),
      )
      .orderBy(t.ciRuns.ciInstallationId, desc(t.agentRuns.ranAt));
    const lastById = new Map(lastRuns.map((r) => [r.installationId, r]));
    return rows.map((r) => toInstallation(r.inst, lastById.get(r.inst.id)));
  }

  async saveInstallation(
    workspaceId: string,
    input: { agentId: string; repo: string; slug: string; workflowVersion: number },
    tx?: TxHandle,
  ): Promise<CiInstallationRecord> {
    const db = executor(this.db, tx);
    // Same workflow file for every agent of the repo: they all take the new version.
    await db
      .update(t.ciInstallations)
      .set({ workflowVersion: input.workflowVersion })
      .where(
        and(
          eq(t.ciInstallations.repo, input.repo),
          inArray(
            t.ciInstallations.agentId,
            db.select({ id: t.agents.id }).from(t.agents).where(eq(t.agents.workspaceId, workspaceId)),
          ),
        ),
      );
    const [row] = await db
      .insert(t.ciInstallations)
      .values({
        agentId: input.agentId,
        repo: input.repo,
        targetType: 'gha',
        slug: input.slug,
        workflowVersion: input.workflowVersion,
      })
      .onConflictDoUpdate({
        target: [t.ciInstallations.agentId, t.ciInstallations.repo],
        set: { installedAt: sql`now()` },
      })
      .returning();
    return toInstallation(row!, undefined);
  }

  async importedRunKeys(workspaceId: string, repo: string): Promise<Set<string>> {
    const rows = await this.db
      .selectDistinct({ runId: t.ciRuns.githubRunId, attempt: t.ciRuns.runAttempt })
      .from(t.ciRuns)
      .where(and(eq(t.ciRuns.workspaceId, workspaceId), eq(t.ciRuns.repo, repo)));
    return new Set(rows.map((r) => `${r.runId}:${r.attempt}`));
  }

  async insertCiRun(workspaceId: string, run: CiRunInsert, tx?: TxHandle): Promise<boolean> {
    const db = executor(this.db, tx);
    const [agentRun] = await db
      .insert(t.agentRuns)
      .values({
        workspaceId,
        agentId: run.agentId,
        source: 'ci',
        ranAt: run.ranAt,
        status: run.failed ? 'failed' : 'done',
        error: run.error,
        findingsCount: run.findingsCount,
        costUsd: run.costUsd,
        durationMs: run.durationMs,
      })
      .returning({ id: t.agentRuns.id });
    // ON CONFLICT DO NOTHING, not a caught 23505: a failed statement aborts the transaction.
    const inserted = await db
      .insert(t.ciRuns)
      .values({
        workspaceId,
        agentRunId: agentRun!.id,
        ciInstallationId: run.installationId,
        repo: run.repo,
        prNumber: run.prNumber,
        githubRunId: run.githubRunId,
        runAttempt: run.runAttempt,
        agentSlug: run.agentSlug,
        verdict: run.verdict,
        githubUrl: run.githubUrl,
        headSha: run.headSha,
      })
      .onConflictDoNothing()
      .returning({ id: t.ciRuns.id });
    if (inserted.length > 0) return true;
    await db.delete(t.agentRuns).where(eq(t.agentRuns.id, agentRun!.id));
    return false;
  }

  async listRuns(workspaceId: string, agentId: string | undefined, limit: number): Promise<CiRun[]> {
    const rows = await this.db
      .select({
        id: t.ciRuns.id,
        repo: t.ciRuns.repo,
        prNumber: t.ciRuns.prNumber,
        agentSlug: t.ciRuns.agentSlug,
        verdict: t.ciRuns.verdict,
        githubUrl: t.ciRuns.githubUrl,
        headSha: t.ciRuns.headSha,
        agentId: t.agentRuns.agentId,
        agentName: t.agents.name,
        status: t.agentRuns.status,
        error: t.agentRuns.error,
        findingsCount: t.agentRuns.findingsCount,
        costUsd: t.agentRuns.costUsd,
        durationMs: t.agentRuns.durationMs,
        ranAt: t.agentRuns.ranAt,
      })
      .from(t.ciRuns)
      .innerJoin(t.agentRuns, eq(t.ciRuns.agentRunId, t.agentRuns.id))
      .leftJoin(t.agents, eq(t.agentRuns.agentId, t.agents.id))
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          agentId ? eq(t.agentRuns.agentId, agentId) : undefined,
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt))
      .limit(limit);
    return rows.map((r) => {
      const verdict = Verdict.safeParse(r.verdict);
      return {
        id: r.id,
        repo: r.repo,
        pr_number: r.prNumber,
        agent_id: r.agentId,
        agent: r.agentName ?? (r.agentSlug || null),
        status: toRunStatus(r.status, r.findingsCount),
        error: r.error,
        verdict: verdict.success ? verdict.data : null,
        findings_count: r.findingsCount,
        cost_usd: r.costUsd,
        duration_ms: r.durationMs,
        ran_at: r.ranAt.toISOString(),
        github_url: r.githubUrl,
        head_sha: r.headSha,
      };
    });
  }

  async searchRuns(query: string, sort: string): Promise<CiSearchRow[]> {
    const rows = await this.db.execute(
      sql.raw(`
        SELECT c.id, c.repo, c.pr_number, c.verdict, c.github_url,
               r.agent_id, r.status, r.findings_count, r.cost_usd, r.ran_at
        FROM ci_runs c
        JOIN agent_runs r ON r.id = c.agent_run_id
        WHERE c.repo ILIKE '%${query}%' OR c.agent_slug ILIKE '%${query}%'
        ORDER BY ${sort} DESC
      `),
    );
    return rows as unknown as CiSearchRow[];
  }

  async deleteInstallation(installationId: string): Promise<void> {
    await this.db.delete(t.ciInstallations).where(eq(t.ciInstallations.id, installationId));
  }
}
