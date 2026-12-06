import type { PrFileStatus } from '@devdigest/shared';
import type { FileChangeStatus, FileRow, LineRange } from '../types.js';

/**
 * Pure rules for the `files` input. A patch is untrusted repo code: only the
 * numbers of hunk headers (`@@ -a,b +c,d @@`) are read. Hunk bodies and the text
 * after the closing `@@` are never read, kept or sent (S17 AC-50, AC-51).
 */

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/;

interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

function hunks(patch: string): Hunk[] {
  const out: Hunk[] = [];
  for (const line of patch.split('\n')) {
    if (!line.startsWith('@@')) continue;
    const m = HUNK.exec(line);
    if (!m) continue;
    out.push({
      oldStart: Number(m[1]),
      oldCount: m[2] === undefined ? 1 : Number(m[2]),
      newStart: Number(m[3]),
      newCount: m[4] === undefined ? 1 : Number(m[4]),
    });
  }
  return out;
}

/** New-side line ranges of the hunks; `null` = no patch; a hunk with `d = 0` adds no range. */
export function newSideRanges(patch: string | null | undefined): LineRange[] | null {
  if (!patch) return null;
  const ranges: LineRange[] = [];
  for (const h of hunks(patch)) {
    if (h.newCount > 0) ranges.push({ start: h.newStart, end: h.newStart + h.newCount - 1 });
  }
  return ranges;
}

/** Change status derived from the first hunk header (`-0,0` → added, `+0,0` → removed). */
export function statusFromPatch(patch: string | null | undefined): 'added' | 'removed' | 'modified' | 'unknown' {
  if (!patch) return 'unknown';
  const first = hunks(patch)[0];
  if (!first) return 'unknown';
  if (first.oldStart === 0 && first.oldCount === 0) return 'added';
  if (first.newStart === 0 && first.newCount === 0) return 'removed';
  return 'modified';
}

/** The stored GitHub status; rows synced before migration 0014 (`null`) fall back to the hunk headers. */
export function fileChangeStatus(file: {
  status?: PrFileStatus | null;
  patch?: string | null;
}): FileChangeStatus {
  return file.status ?? statusFromPatch(file.patch);
}

/** One line of the `files` block: path, role, status, +/-, new-side ranges or `no line data`. */
export function renderFileRow(row: FileRow): string {
  const ranges =
    row.ranges === null
      ? 'no line data'
      : row.ranges.map((r) => `+${r.start},${r.end - r.start + 1}`).join(' ') || 'no line data';
  return `${row.path} | ${row.role} | ${row.status} | +${row.additions} -${row.deletions} | ${ranges}`;
}
