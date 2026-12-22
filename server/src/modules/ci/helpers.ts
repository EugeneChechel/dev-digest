import type { CiRunStatus } from '@devdigest/shared';

/** `failed` stays failed; a finished run with no findings is `no_findings`. */
export function toRunStatus(status: string | null, findingsCount: number | null): CiRunStatus {
  if (status === 'failed') return 'failed';
  return (findingsCount ?? 0) === 0 ? 'no_findings' : 'succeeded';
}
