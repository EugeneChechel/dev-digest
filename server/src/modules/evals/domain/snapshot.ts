import { createHash } from 'node:crypto';
import type { CaseSnapshot } from '../types.js';

/** Snapshot helper (pure): content hash of the frozen case copy. */

/** JSON with object keys sorted at every level, so equal content hashes equally. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** sha256 (hex) of the canonical JSON of the cases, ordered by case id (AC-25). */
export function snapshotHash(cases: CaseSnapshot[]): string {
  const sorted = [...cases].sort((a, b) => (a.case_id < b.case_id ? -1 : a.case_id > b.case_id ? 1 : 0));
  return createHash('sha256').update(canonical(sorted)).digest('hex');
}
