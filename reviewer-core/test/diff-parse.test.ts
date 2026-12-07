import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff } from '../src/index.js';

const raw = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,3 +1,4 @@',
  ' line1',
  '-old',
  '+new',
  '+added',
  ' line3',
  '@@ -20 +21,2 @@',
  ' ctx',
  '+tail',
  'diff --git a/src/new.ts b/src/new.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/src/new.ts',
  '@@ -0,0 +1,2 @@',
  '+one',
  '+two',
  'diff --git a/src/gone.ts b/src/gone.ts',
  'deleted file mode 100644',
  '--- a/src/gone.ts',
  '+++ /dev/null',
  '@@ -1,2 +0,0 @@',
  '-x',
  '-y',
].join('\n');

describe('parseUnifiedDiff', () => {
  const diff = parseUnifiedDiff(raw);

  it('keeps the raw text and drops path-less (deleted) files', () => {
    expect(diff.raw).toBe(raw);
    expect(diff.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/new.ts']);
  });

  it('counts additions and deletions per file', () => {
    expect(diff.files[0]).toMatchObject({ additions: 3, deletions: 1 });
    expect(diff.files[1]).toMatchObject({ additions: 2, deletions: 0 });
  });

  it('tracks new-side line numbers across multiple hunks incl. context lines', () => {
    const [h1, h2] = diff.files[0]!.hunks;
    expect(h1!.newLineNumbers).toEqual([1, 2, 3, 4]);
    expect(h2).toMatchObject({ oldStart: 20, oldLines: 1, newStart: 21, newLines: 2 });
    expect(h2!.newLineNumbers).toEqual([21, 22]);
  });

  it('handles a new file from /dev/null', () => {
    expect(diff.files[1]!.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });
});
