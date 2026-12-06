import { and, eq, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { OnboardingReason } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { OnboardingStore } from './ports.js';
import type { ClaimResult, FinishInput, StoredOnboardingRow } from './types.js';

type OnboardingRow = typeof t.onboarding.$inferSelect;

const Reasons = z.array(OnboardingReason);

/** Row → domain record. Infrastructure-side mapper: the row type stops here (OA-D2). */
function toStoredRow(row: OnboardingRow): StoredOnboardingRow {
  const reasons = Reasons.safeParse(row.generationReasons);
  return {
    repoId: row.repoId,
    json: row.json,
    generationState: row.generationState,
    generationId: row.generationId,
    generationStartedAt: row.generationStartedAt,
    generationJobStartedAt: row.generationJobStartedAt,
    generationReasons: reasons.success ? reasons.data : [],
  };
}

/** The deadline base: the job start, or the claim time until the job starts. */
const deadlineBase = sql`coalesce(${t.onboarding.generationJobStartedAt}, ${t.onboarding.generationStartedAt})`;

/** onboarding — data access for `onboarding` (owned by this module). One row per repo. */
export class OnboardingRepository implements OnboardingStore {
  constructor(private readonly db: Db) {}

  async find(repoId: string): Promise<StoredOnboardingRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.onboarding)
      .where(eq(t.onboarding.repoId, repoId))
      .limit(1);
    return row ? toStoredRow(row) : undefined;
  }

  /** One upsert: the slot is taken unless a live (younger than `staleBefore`) generation owns it. */
  async claim(repoId: string, generationId: string, now: Date, staleBefore: Date): Promise<ClaimResult> {
    const taken = {
      generationState: 'generating' as const,
      generationId,
      generationStartedAt: now,
      generationJobStartedAt: null,
      generationReasons: [],
    };
    const [row] = await this.db
      .insert(t.onboarding)
      .values({ repoId, ...taken })
      .onConflictDoUpdate({
        target: t.onboarding.repoId,
        set: taken,
        setWhere: or(
          ne(t.onboarding.generationState, 'generating'),
          sql`${deadlineBase} < ${staleBefore.toISOString()}::timestamptz`,
        ),
      })
      .returning();
    if (row) return { claimed: true, current: toStoredRow(row) };
    return { claimed: false, current: (await this.find(repoId)) ?? null };
  }

  /** One conditional UPDATE: records the job's real start (the deadline base); `generation_started_at` stays the claim time. */
  async restart(repoId: string, generationId: string, now: Date, windowMs: number): Promise<boolean> {
    const rows = await this.db
      .update(t.onboarding)
      .set({ generationJobStartedAt: now })
      .where(
        and(
          eq(t.onboarding.repoId, repoId),
          eq(t.onboarding.generationId, generationId),
          eq(t.onboarding.generationState, 'generating'),
          sql`${deadlineBase} > ${new Date(now.getTime() - windowMs).toISOString()}::timestamptz`,
        ),
      )
      .returning({ repoId: t.onboarding.repoId });
    return rows.length > 0;
  }

  /** One conditional UPDATE: applies only while `generationId` owns the row and is not past the deadline. */
  async finish(repoId: string, generationId: string, notBefore: Date, input: FinishInput): Promise<boolean> {
    const set: Partial<typeof t.onboarding.$inferInsert> = {
      generationState: input.state,
      generationReasons: input.reasons,
    };
    if (input.tourJson !== undefined) {
      set.json = input.tourJson;
      set.generatedAt = new Date();
    }
    const rows = await this.db
      .update(t.onboarding)
      .set(set)
      .where(
        and(
          eq(t.onboarding.repoId, repoId),
          eq(t.onboarding.generationId, generationId),
          eq(t.onboarding.generationState, 'generating'),
          sql`${deadlineBase} >= ${notBefore.toISOString()}::timestamptz`,
        ),
      )
      .returning({ repoId: t.onboarding.repoId });
    return rows.length > 0;
  }
}
