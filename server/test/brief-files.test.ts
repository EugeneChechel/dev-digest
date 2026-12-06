/**
 * T1 / T1b — brief `files` input rules (SPEC-17 AC-50…AC-52, NFR-6).
 * Only hunk-header numbers are read: no `+`/`-` body line and no `@@` tail reach the messages.
 */
import { describe, it, expect } from 'vitest';
import { fileChangeStatus, newSideRanges, renderFileRow, statusFromPatch } from '../src/modules/brief/domain/files.js';
import { buildBriefMessages } from '../src/modules/brief/domain/prompt.js';
import type { FileRow } from '../src/modules/brief/types.js';

const PATCH = [
  '@@ -10,3 +10,4 @@ function secretTail(token = "sk_live_TAILMARK")',
  ' context line',
  '+  const stripeKey = "sk_live_BODYMARK";',
  '-  const old = 1;',
  '@@ -40,2 +41,6 @@',
  '+another body line',
].join('\n');

describe('newSideRanges', () => {
  it('returns new-side ranges `start..start+count-1`, a missing count means 1, a pure deletion hunk adds none', () => {
    expect(newSideRanges(PATCH)).toEqual([
      { start: 10, end: 13 },
      { start: 41, end: 46 },
    ]);
    expect(newSideRanges('@@ -5 +7 @@')).toEqual([{ start: 7, end: 7 }]);
    expect(newSideRanges('@@ -1,3 +0,0 @@\n-a\n-b\n-c')).toEqual([]);
  });

  it('no patch → null, rendered as `no line data`', () => {
    expect(newSideRanges(null)).toBeNull();
    expect(newSideRanges(undefined)).toBeNull();
    expect(newSideRanges('')).toBeNull();
    const row: FileRow = { path: 'a.png', role: 'core', status: 'modified', additions: 0, deletions: 0, ranges: null };
    expect(renderFileRow(row)).toContain('no line data');
  });
});

describe('file rows sent to the model', () => {
  it('contain path, role, status, +/- and ranges, and never a patch body line or a hunk-header tail', () => {
    const row = renderFileRow({
      path: 'src/config.ts',
      role: 'core',
      status: fileChangeStatus({ status: null, patch: PATCH }),
      additions: 2,
      deletions: 1,
      ranges: newSideRanges(PATCH),
    });
    expect(row).toBe('src/config.ts | core | modified | +2 -1 | +10,4 +41,6');
    const messages = buildBriefMessages('SYSTEM', [{ label: 'files', text: row }]);
    const all = messages.map((m) => m.content).join('\n');
    for (const leak of ['sk_live_BODYMARK', 'sk_live_TAILMARK', 'another body line', 'context line', 'secretTail']) {
      expect(all).not.toContain(leak);
    }
  });
});

describe('fileChangeStatus (T1b)', () => {
  it('a stored GitHub status wins over the patch', () => {
    expect(fileChangeStatus({ status: 'renamed', patch: '@@ -0,0 +1,2 @@' })).toBe('renamed');
  });

  it('a row synced before migration 0014 (null) falls back to the hunk headers', () => {
    expect(fileChangeStatus({ status: null, patch: '@@ -0,0 +1,5 @@\n+x' })).toBe('added');
    expect(fileChangeStatus({ status: undefined, patch: '@@ -1,5 +0,0 @@\n-x' })).toBe('removed');
    expect(statusFromPatch('@@ -3,2 +3,4 @@')).toBe('modified');
  });

  it('no stored status and no patch → unknown', () => {
    expect(fileChangeStatus({ status: null, patch: null })).toBe('unknown');
    expect(fileChangeStatus({})).toBe('unknown');
  });
});
