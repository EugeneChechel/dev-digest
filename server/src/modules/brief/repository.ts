import { eq } from 'drizzle-orm';
import type { PrBriefRecord } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BriefStore } from './ports.js';

/** Postgres foreign_key_violation. */
const FK_VIOLATION = '23503';

/** drizzle may wrap the driver error: the code is on the error or on its `cause`. */
function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code ?? e?.cause?.code;
}

/** brief — data access for `pr_brief` (owned by this module). One row per PR. */
export class BriefRepository implements BriefStore {
  constructor(private readonly db: Db) {}

  async find(prId: string): Promise<unknown | undefined> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .where(eq(t.prBrief.prId, prId))
      .limit(1);
    return row?.json;
  }

  /** Single upsert (no transaction needed, OA-A3). `false` when the PR was deleted meanwhile. */
  async save(prId: string, record: PrBriefRecord): Promise<boolean> {
    try {
      await this.db
        .insert(t.prBrief)
        .values({ prId, json: record })
        .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: record } });
      return true;
    } catch (err) {
      if (pgCode(err) === FK_VIOLATION) return false;
      throw err;
    }
  }
}
