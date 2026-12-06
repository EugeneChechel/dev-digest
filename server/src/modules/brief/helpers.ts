import { PrBriefRecord, type BriefStaleReason } from '@devdigest/shared';

/**
 * brief — pure domain functions (OA-D1). No I/O, no framework, no ORM.
 */

/** A stored record that no longer parses against the current contract is treated as absent (AC-58). */
export function parseStoredBrief(json: unknown): PrBriefRecord | null {
  if (json === undefined || json === null) return null;
  const parsed = PrBriefRecord.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** Why a stored brief is stale. A change of the model is not a reason (AC-57). */
export function staleReasons(
  record: PrBriefRecord,
  currentHeadSha: string,
  generatorVersion: number,
): BriefStaleReason[] {
  const reasons: BriefStaleReason[] = [];
  if (record.metadata.head_sha !== currentHeadSha) reasons.push('head_moved');
  if (record.metadata.generator_version !== generatorVersion) reasons.push('generator_changed');
  return reasons;
}

/** The record with its `stale` flags computed against the current head and generator version. */
export function withStale(record: PrBriefRecord, currentHeadSha: string, generatorVersion: number): PrBriefRecord {
  const stale_reasons = staleReasons(record, currentHeadSha, generatorVersion);
  return { ...record, metadata: { ...record.metadata, stale: stale_reasons.length > 0, stale_reasons } };
}
