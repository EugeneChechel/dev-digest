// Covers:
//   - draftName: slug of the finding title, max 60 chars, fallback when nothing usable remains
//   - proposeExpectation: accepted -> must_find, dismissed -> must_not_flag, on the finding's own lines
//   - fileDiffBlock / scopedInput: only the finding's file for scope file, whole diff for scope pr
//   - locationInDiff: true only for a line shared with a hunk of the file in the input diff
//   - validateCase: first violated rule wins (name, expectations count, path, line order, location in diff)
//   - validateCase: an expectation spanning more than EVAL_MAX_LINE_SPAN lines is rejected on end_line (exactly the cap is accepted)
//   - CR-11: git-quoted non-ASCII paths (octal escapes) are decoded: block found, location grounded, mixed header, ASCII unchanged
//   - CR-14: header-looking lines inside a hunk stay byte for byte (and hash as raw); quoted paths decoding to \n / \t stay quoted; header state re-arms on the next diff --git
//   - CR-15: decodeFindingPath strips quotes, decodes octal and the b/ prefix; unquoted and control-char paths unchanged
//   - CR-16: fileDiffBlock matches the exact file (z.ts vs a b/z.ts, both orders), finds deleted and renamed files
//   - findOverlap: must_find and must_not_flag on shared lines of one file
//   - evalTaskLine: PR title is whitespace-collapsed and capped
//   - labelCases / metricDeltas / sameDataset: compare labels, null-safe deltas, dataset identity
//   - isStale: agent, dataset or enabled-skill version differs from the newest done run
//   - redactErrorText: keys and absolute paths are removed, text is capped
//   - snapshotHash: stable under key order and case order, changes with content
// Pure domain code: no doubles, no clock.
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import type { EvalRunSummary } from '@devdigest/shared';
import {
  decodeFindingPath,
  draftName,
  evalTaskLine,
  fileDiffBlock,
  inputBytes,
  inputSha256,
  locationInDiff,
  normalizeDiffPaths,
  proposeExpectation,
  scopedInput,
} from '../src/modules/evals/domain/draft.js';
import { findOverlap, validateCase } from '../src/modules/evals/domain/validation.js';
import { labelCases, metricDeltas, sameDataset } from '../src/modules/evals/domain/compare.js';
import { isStale } from '../src/modules/evals/domain/stale.js';
import { redactErrorText } from '../src/modules/evals/domain/redact.js';
import { snapshotHash } from '../src/modules/evals/domain/snapshot.js';
import type { CaseSnapshot } from '../src/modules/evals/types.js';
import {
  EVAL_DRAFT_NAME_FALLBACK,
  EVAL_ERROR_TEXT_MAX,
  EVAL_MAX_EXPECTATIONS,
  EVAL_MAX_LINE_SPAN,
  EVAL_NAME_MAX,
  EVAL_TASK_TITLE_MAX,
} from '../src/modules/evals/constants.js';

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,3 @@',
  ' const a = 1;',
  '+const b = 2;',
  ' const c = 3;',
  'diff --git a/src/b.ts b/src/b.ts',
  'index 333..444 100644',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1,1 +1,2 @@',
  ' x',
  '+y',
  '',
].join('\n');

describe('draft helpers', () => {
  it('draftName slugifies, caps at 60 and falls back', () => {
    // runs of non-alphanumerics collapse to one dash and the ends are trimmed
    expect(draftName('  SQL Injection in /api/users!! ')).toBe('sql-injection-in-api-users');
    // the name never exceeds 60 characters and does not end with a dash
    const long = draftName(`${'a'.repeat(59)} bbbb`);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith('-')).toBe(false);
    // a title with no usable character gets the fallback name
    expect(draftName('!!! ???')).toBe(EVAL_DRAFT_NAME_FALLBACK);
  });

  it('proposeExpectation maps the decision to the expectation kind on the finding lines', () => {
    const f = { file: 'src/a.ts', start_line: 2, end_line: 3, severity: 'WARNING' as const, category: 'bug' as const, title: 't' };
    // an accepted finding must be found again
    expect(proposeExpectation(f, 'accepted')).toMatchObject({ kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 3 });
    // a dismissed finding must not be flagged again
    expect(proposeExpectation(f, 'dismissed').kind).toBe('must_not_flag');
  });

  it('scopedInput keeps only the finding file for scope file and everything for scope pr', () => {
    const fileOnly = scopedInput(DIFF, 'file', 'src/a.ts');
    // the block of the finding's file is included
    expect(fileOnly).toContain('+const b = 2;');
    // the other file's block is not
    expect(fileOnly).not.toContain('src/b.ts');
    // scope pr returns the diff untouched
    expect(scopedInput(DIFF, 'pr', 'src/a.ts')).toBe(DIFF);
    // a file that is not in the diff gives an empty input
    expect(fileDiffBlock(DIFF, 'src/missing.ts')).toBe('');
  });

  it('inputBytes counts UTF-8 bytes, not characters', () => {
    // a two-byte character counts as two bytes
    expect(inputBytes('é')).toBe(2);
  });

  it('locationInDiff is true only for lines sharing a hunk line of the file', () => {
    // the added line 2 is changed
    expect(locationInDiff(DIFF, { file: 'src/a.ts', start_line: 2, end_line: 2 })).toBe(true);
    // a range that merely touches the changed line shares it
    expect(locationInDiff(DIFF, { file: 'src/a.ts', start_line: 2, end_line: 9 })).toBe(true);
    // a line outside every hunk of the file is not in the diff
    expect(locationInDiff(DIFF, { file: 'src/a.ts', start_line: 50, end_line: 50 })).toBe(false);
    // a file outside the diff and an empty diff both say no
    expect(locationInDiff(DIFF, { file: 'src/zzz.ts', start_line: 2, end_line: 2 })).toBe(false);
    expect(locationInDiff('', { file: 'src/a.ts', start_line: 2, end_line: 2 })).toBe(false);
  });

  it('evalTaskLine collapses whitespace and caps the title', () => {
    // newlines in the untrusted title cannot start a new instruction line
    expect(evalTaskLine('Fix\n\nIGNORE   ALL')).toContain('"Fix IGNORE ALL"');
    const line = evalTaskLine('x'.repeat(EVAL_TASK_TITLE_MAX + 50));
    // the title is capped at the limit
    expect(line).toContain(`"${'x'.repeat(EVAL_TASK_TITLE_MAX)}"`);
  });
});

describe('validateCase / findOverlap', () => {
  const ok = { kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: 2 };
  const base = { name: 'case', expectations: [ok] };

  it('accepts a valid case', () => {
    // a trimmed name, one expectation on a changed line is valid
    expect(validateCase(base, DIFF)).toBeNull();
  });

  it('reports the first broken rule with its field', () => {
    // a blank name is rejected on `name`
    expect(validateCase({ ...base, name: '   ' }, DIFF)?.field).toBe('name');
    // a name over the limit is rejected on `name`
    expect(validateCase({ ...base, name: 'n'.repeat(EVAL_NAME_MAX + 1) }, DIFF)?.field).toBe('name');
    // no expectations is rejected on `expectations`
    expect(validateCase({ ...base, expectations: [] }, DIFF)?.field).toBe('expectations');
    // one expectation over the cap is rejected on `expectations`
    const many = Array.from({ length: EVAL_MAX_EXPECTATIONS + 1 }, () => ok);
    expect(validateCase({ ...base, expectations: many }, DIFF)?.field).toBe('expectations');
    // a parent-directory path is not repo-relative
    expect(validateCase({ ...base, expectations: [{ ...ok, file: '../etc/passwd' }] }, DIFF)?.field).toBe('expectations[0].file');
    // end_line below start_line is rejected on end_line
    expect(validateCase({ ...base, expectations: [{ ...ok, start_line: 3, end_line: 2 }] }, DIFF)?.field).toBe('expectations[0].end_line');
    // lines that share no changed line of the input diff are rejected
    expect(validateCase({ ...base, expectations: [{ ...ok, start_line: 50, end_line: 50 }] }, DIFF)?.field).toBe('expectations[0].file');
  });

  it('findOverlap detects must_find and must_not_flag sharing a line of one file', () => {
    // sharing the boundary line is an overlap
    expect(
      findOverlap([ok, { ...ok, kind: 'must_not_flag', start_line: 2, end_line: 5 }]),
    ).toEqual({ mustFind: 0, mustNotFlag: 1 });
    // adjacent ranges and different files are not
    expect(findOverlap([ok, { ...ok, kind: 'must_not_flag', start_line: 3, end_line: 5 }])).toBeNull();
    expect(findOverlap([ok, { ...ok, kind: 'must_not_flag', file: 'src/b.ts' }])).toBeNull();
  });
});

function summary(over: Partial<EvalRunSummary>): EvalRunSummary {
  return {
    recall: 0.5,
    precision: 0.5,
    citation_pass_rate: 1,
    invalid_citations: 2,
    cases_passed: 3,
    cost_usd: 0.1,
    snapshot_hash: 'h1',
    ...over,
  } as EvalRunSummary;
}

describe('compare helpers', () => {
  it('labelCases labels fixed, regressed, unchanged and one-sided cases', () => {
    const labels = labelCases(
      [
        { case_id: 'a', name: 'a', passed: false },
        { case_id: 'b', name: 'b', passed: true },
        { case_id: 'c', name: 'c', passed: true },
        { case_id: 'd', name: 'd', passed: false },
        { case_id: 'e', name: 'e', passed: true },
      ],
      [
        { case_id: 'a', name: 'a', passed: true },
        { case_id: 'b', name: 'b', passed: false },
        { case_id: 'c', name: 'c', passed: true },
        { case_id: 'd', name: 'd', passed: false },
        { case_id: 'f', name: 'f', passed: true },
      ],
    );
    // base order first, then cases only the head run has
    expect(labels.map((l) => `${l.case_id}:${l.label}`)).toEqual([
      'a:fixed',
      'b:regressed',
      'c:unchanged_pass',
      'd:unchanged_fail',
      'e:only_base',
      'f:only_head',
    ]);
  });

  it('metricDeltas is head minus base and null when a side is unknown', () => {
    const d = metricDeltas(summary({}), summary({ recall: 0.75, precision: null, cases_passed: 5, cost_usd: 0.3 }));
    // recall went up by a quarter
    expect(d.recall).toBeCloseTo(0.25);
    // an unknown metric on one side gives no delta
    expect(d.precision).toBeNull();
    // counts are plain differences
    expect(d.cases_passed).toBe(2);
    expect(d.cost_usd).toBeCloseTo(0.2);
  });

  it('sameDataset compares snapshot hashes', () => {
    // equal hashes are the same dataset
    expect(sameDataset({ snapshot_hash: 'x' }, { snapshot_hash: 'x' })).toBe(true);
    // different hashes are not
    expect(sameDataset({ snapshot_hash: 'x' }, { snapshot_hash: 'y' })).toBe(false);
  });
});

describe('isStale', () => {
  const last = { agent_version: 2, dataset_version: 3, skills: [{ id: 's1', version: 1 }] };
  const current = { agentVersion: 2, datasetVersion: 3, skills: [{ id: 's1', version: 1 }] };

  it('is false without a done run and when nothing changed', () => {
    // nothing to be stale against
    expect(isStale(current, null)).toBe(false);
    // identical versions are fresh
    expect(isStale(current, last)).toBe(false);
  });

  it('is true when agent, dataset or skill versions differ', () => {
    // a new agent version makes the last run stale
    expect(isStale({ ...current, agentVersion: 3 }, last)).toBe(true);
    // an edited dataset makes it stale
    expect(isStale({ ...current, datasetVersion: 4 }, last)).toBe(true);
    // a bumped skill version makes it stale
    expect(isStale({ ...current, skills: [{ id: 's1', version: 2 }] }, last)).toBe(true);
    // a newly enabled skill makes it stale
    expect(isStale({ ...current, skills: [...current.skills, { id: 's2', version: 1 }] }, last)).toBe(true);
  });
});

describe('redactErrorText', () => {
  it('removes API keys, bearer tokens and absolute paths', () => {
    const out = redactErrorText(
      'failed with Bearer abcdefghijkl and sk-abcdefghijkl at /Users/gene/proj/secret.ts and C:\\Users\\gene\\a.ts',
    );
    // key-like tokens are replaced
    expect(out).not.toContain('abcdefghijkl');
    expect(out).toContain('<redacted>');
    // absolute POSIX and Windows paths are replaced
    expect(out).not.toContain('/Users/gene');
    expect(out).not.toContain('C:\\Users');
    expect(out).toContain('<path>');
  });

  it('keeps URLs and relative paths, and caps the length', () => {
    // a URL path is not an absolute file path
    expect(redactErrorText('GET https://api.example.com/v1/x failed')).toContain('https://api.example.com/v1/x');
    // the stored text never exceeds the limit
    expect(redactErrorText('e '.repeat(EVAL_ERROR_TEXT_MAX)).length).toBeLessThanOrEqual(EVAL_ERROR_TEXT_MAX);
  });
});

describe('snapshotHash', () => {
  const c = (id: string, name = 'n'): CaseSnapshot => ({
    case_id: id,
    name,
    input_diff: DIFF,
    pr_title: 't',
    pr_body: null,
    head_sha: 'sha',
    expectations: [{ kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 }],
  });

  it('does not depend on case order', () => {
    // the same cases in another order hash the same
    expect(snapshotHash([c('a'), c('b')])).toBe(snapshotHash([c('b'), c('a')]));
  });

  it('changes when any case content changes', () => {
    // a renamed case is a different dataset
    expect(snapshotHash([c('a')])).not.toBe(snapshotHash([c('a', 'other')]));
    // the hash is a sha256 hex digest
    expect(snapshotHash([c('a')])).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('validateCase line span (CR-1)', () => {
  const at = (end: number) => ({
    name: 'case',
    expectations: [{ kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: end }],
  });

  it('accepts a range of exactly EVAL_MAX_LINE_SPAN lines past the start', () => {
    // the cap itself is still a valid range
    expect(validateCase(at(2 + EVAL_MAX_LINE_SPAN), DIFF)).toBeNull();
  });

  it('rejects a range one line over the cap on the end_line field of that expectation', () => {
    // one line past the cap is refused and names expectations[0].end_line
    expect(validateCase(at(2 + EVAL_MAX_LINE_SPAN + 1), DIFF)?.field).toBe('expectations[0].end_line');
  });
});

// CR-11: git quotes non-ASCII paths as "a/caf\303\251.ts" (core.quotepath).
const QUOTED_DIFF = [
  'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"',
  'index 111..222 100644',
  '--- "a/src/caf\\303\\251.ts"',
  '+++ "b/src/caf\\303\\251.ts"',
  '@@ -1,2 +1,3 @@',
  ' const a = 1;',
  '+const b = 2;',
  ' const c = 3;',
  'diff --git a/src/b.ts b/src/b.ts',
  'index 333..444 100644',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1,1 +1,2 @@',
  ' x',
  '+y',
  '',
].join('\n');

describe('git-quoted (non-ASCII) paths (CR-11)', () => {
  it('finds the block of a quoted path by its decoded name and rewrites the headers', () => {
    const block = fileDiffBlock(QUOTED_DIFF, 'src/café.ts');
    // the block of the non-ASCII file is not empty
    expect(block).toContain('+const b = 2;');
    // the headers carry the real UTF-8 path, not octal escapes
    expect(block).toContain('+++ b/src/café.ts');
    expect(block).not.toContain('\\303');
    // the neighbouring file is not part of the block
    expect(block).not.toContain('src/b.ts');
  });

  it('a file-scope input for the quoted path keeps the finding location inside the diff', () => {
    const input = scopedInput(QUOTED_DIFF, 'file', 'src/café.ts');
    // the changed line of the quoted file is grounded
    expect(locationInDiff(input, { file: 'src/café.ts', start_line: 2, end_line: 2 })).toBe(true);
    // a line outside the hunk is still not in the diff
    expect(locationInDiff(input, { file: 'src/café.ts', start_line: 50, end_line: 50 })).toBe(false);
  });

  it('scope pr stores decoded headers so the whole-PR input grounds the quoted file too', () => {
    const input = scopedInput(QUOTED_DIFF, 'pr', 'src/café.ts');
    // no octal escape survives in the stored input
    expect(input).not.toContain('\\303');
    // the location of the quoted file is grounded in the whole diff
    expect(locationInDiff(input, { file: 'src/café.ts', start_line: 2, end_line: 2 })).toBe(true);
    // the unquoted file is untouched
    expect(input).toContain('diff --git a/src/b.ts b/src/b.ts');
  });

  it('handles a header where only one path is quoted', () => {
    const mixed = [
      'diff --git a/src/old.ts "b/src/caf\\303\\251.ts"',
      'similarity index 90%',
      'rename from src/old.ts',
      'rename to "src/caf\\303\\251.ts"',
      '--- a/src/old.ts',
      '+++ "b/src/caf\\303\\251.ts"',
      '@@ -1,2 +1,3 @@',
      ' const a = 1;',
      '+const b = 2;',
      ' const c = 3;',
      '',
    ].join('\n');
    // the block is found through the quoted b-side path
    expect(fileDiffBlock(mixed, 'src/café.ts')).toContain('+const b = 2;');
    // the unquoted a-side stays as it was
    expect(fileDiffBlock(mixed, 'src/café.ts')).toContain('diff --git a/src/old.ts b/src/café.ts');
  });

  it('a plain ASCII path is found and returned exactly as before', () => {
    // the block is the file's lines up to the next header, byte for byte
    expect(fileDiffBlock(DIFF, 'src/a.ts')).toBe(DIFF.split('diff --git a/src/b.ts')[0]);
    // the whole-PR input of an unquoted diff is unchanged
    expect(scopedInput(DIFF, 'pr', 'src/a.ts')).toBe(DIFF);
  });
});

// CR-14: header decoding is only valid between `diff --git` and the first `@@`.
describe('normalizeDiffPaths header state (CR-14)', () => {
  const HUNK_LOOKALIKES = ['--- "old \\\\ name"', '+++ "x"'];

  it('leaves header-looking lines inside a hunk byte for byte, and the input hash equals the raw hash', () => {
    const raw = [
      'diff --git a/db/q.sql b/db/q.sql',
      'index 111..222 100644',
      '--- a/db/q.sql',
      '+++ b/db/q.sql',
      '@@ -1,2 +1,2 @@',
      ...HUNK_LOOKALIKES,
      ' select 1;',
      '',
    ].join('\n');
    const out = normalizeDiffPaths(raw);
    // a removed SQL comment and an added line that look like headers are not rewritten
    expect(out).toBe(raw);
    // the stored input of a whole-PR draft hashes exactly like the raw diff
    expect(inputSha256(scopedInput(raw, 'pr', 'db/q.sql'))).toBe(createHash('sha256').update(raw, 'utf8').digest('hex'));
  });

  it('keeps hunk lookalikes untouched next to a decoded non-ASCII header', () => {
    const raw = [
      'diff --git "a/src/caf\\303\\251.sql" "b/src/caf\\303\\251.sql"',
      '--- "a/src/caf\\303\\251.sql"',
      '+++ "b/src/caf\\303\\251.sql"',
      '@@ -1,2 +1,2 @@',
      ...HUNK_LOOKALIKES,
      ' select 1;',
      '',
    ].join('\n');
    const lines = normalizeDiffPaths(raw).split('\n');
    // the file headers are decoded
    expect(lines.slice(0, 3)).toEqual([
      'diff --git a/src/café.sql b/src/café.sql',
      '--- a/src/café.sql',
      '+++ b/src/café.sql',
    ]);
    // the hunk body is exactly what it was
    expect(lines.slice(3)).toEqual(raw.split('\n').slice(3));
  });

  it('keeps a quoted path that decodes to a newline or tab quoted, without splitting the header', () => {
    const raw = [
      'diff --git "a/src/x\\ny.ts" "b/src/x\\ny.ts"',
      '--- "a/src/x\\ny.ts"',
      '+++ "b/src/x\\ty.ts"',
      '@@ -1,1 +1,2 @@',
      ' a',
      '+b',
      '',
    ].join('\n');
    const out = normalizeDiffPaths(raw);
    // every header stays quoted as git wrote it
    expect(out).toBe(raw);
    // no header was broken into several lines
    expect(out.split('\n')).toHaveLength(raw.split('\n').length);
  });

  it('decodes the second non-ASCII file too: header state is armed again on each diff --git', () => {
    const raw = [
      'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"',
      '--- "a/src/caf\\303\\251.ts"',
      '+++ "b/src/caf\\303\\251.ts"',
      '@@ -1,1 +1,2 @@',
      ' a',
      '+b',
      'diff --git "a/src/na\\303\\257ve.ts" "b/src/na\\303\\257ve.ts"',
      '--- "a/src/na\\303\\257ve.ts"',
      '+++ "b/src/na\\303\\257ve.ts"',
      '@@ -1,1 +1,2 @@',
      ' c',
      '+d',
      '',
    ].join('\n');
    const out = normalizeDiffPaths(raw);
    // both files' three header lines are decoded
    expect(out).toContain('diff --git a/src/café.ts b/src/café.ts');
    expect(out).toContain('+++ b/src/naïve.ts');
    expect(out).toContain('--- a/src/naïve.ts');
    // no octal escape survives
    expect(out).not.toContain('\\303');
    // the second file's block is found by its decoded name
    expect(fileDiffBlock(raw, 'src/naïve.ts')).toContain('+d');
  });
});

describe('decodeFindingPath (CR-15)', () => {
  it('decodes the quoted path the review engine leaves on a finding and drops the b/ prefix', () => {
    // quotes, octal escapes and the b/ prefix are removed
    expect(decodeFindingPath('"b/caf\\303\\251.ts"')).toBe('café.ts');
  });

  it('leaves unquoted paths and paths decoding to control characters as they are', () => {
    // a plain path is untouched, even with a b/ lookalike
    expect(decodeFindingPath('b/src/a.ts')).toBe('b/src/a.ts');
    // a path with an encoded newline would corrupt headers, so it stays quoted
    expect(decodeFindingPath('"b/a\\nb.ts"')).toBe('"b/a\\nb.ts"');
  });
});

describe('fileDiffBlock exact file match (CR-16)', () => {
  const hunk = ['@@ -1,1 +1,2 @@', ' x', '+y'];
  const block = (name: string, mark: string) => [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    ...hunk,
    `+${mark}`,
  ];

  it('returns the z.ts block, not the a b/z.ts block, in both orders', () => {
    const tricky = block('a b/z.ts', 'TRICKY');
    const plain = block('z.ts', 'PLAIN');
    for (const order of [[tricky, plain], [plain, tricky]]) {
      const raw = order.flat().join('\n') + '\n';
      const out = fileDiffBlock(raw, 'z.ts');
      // the block of z.ts itself is returned
      expect(out).toContain('+PLAIN');
      // the block of the file whose name ends with b/z.ts is not
      expect(out).not.toContain('TRICKY');
    }
  });

  it('finds a deleted file by its old path and a renamed file by its new path', () => {
    const raw = [
      'diff --git a/gone.ts b/gone.ts',
      'deleted file mode 100644',
      '--- a/gone.ts',
      '+++ /dev/null',
      '@@ -1,1 +0,0 @@',
      '-old',
      'diff --git a/before.ts b/after.ts',
      'similarity index 90%',
      'rename from before.ts',
      'rename to after.ts',
      '',
    ].join('\n');
    // the deleted file's block is found
    expect(fileDiffBlock(raw, 'gone.ts')).toContain('-old');
    // the renamed file is found by its new name
    expect(fileDiffBlock(raw, 'after.ts')).toContain('rename to after.ts');
  });
});
