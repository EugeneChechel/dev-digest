/**
 * Conventions extractor — grounding, model-output limits and scan state (SPEC-19 AC-7,
 * AC-19…AC-29, AC-32, AC-33, AC-61, AC-68). Pure functions, no doubles.
 */
import { describe, it, expect } from 'vitest';
import { StructuredOutputError } from '../src/platform/structured.js';
import {
  MAX_KEPT,
  MODEL_OUTPUT_MAX_CANDIDATES,
  OUTPUT_RULE_MAX,
  SCAN_STALE_MS,
  SNIPPET_MAX_LINES,
} from '../src/modules/conventions/constants.js';
import {
  groundCandidates,
  isSecretLike,
  matchSnippet,
  normalisePath,
} from '../src/modules/conventions/domain/grounding.js';
import {
  classifyModelError,
  validateModelOutput,
  type ConventionModelOutput,
} from '../src/modules/conventions/domain/model-output.js';
import { isStale, scanView } from '../src/modules/conventions/domain/status.js';
import type { KnownCandidate, ScanRecord } from '../src/modules/conventions/types.js';
import { emptyDropCounts } from '../src/modules/conventions/domain/grounding.js';

const FILE = 'import a from "a";\nexport const x = 1;\nexport const y = 2;\n';
const files = [{ path: 'src/a.ts', text: FILE }];

const cand = (over: Partial<ConventionModelOutput['candidates'][number]> = {}) => ({
  rule: 'Use named exports',
  category: 'Exports',
  evidence_path: 'src/a.ts',
  evidence_snippet: 'export const x = 1;',
  confidence: 0.8,
  ...over,
});
const run = (candidates: ConventionModelOutput['candidates'], known: KnownCandidate[] = []) =>
  groundCandidates({ candidates }, files, known);

describe('matchSnippet', () => {
  it('finds the first match with 1-based lines and returns the exact file text, ignoring CRLF and indentation', () => {
    const text = 'a\r\n  if (x) {\r\n    go();\r\n  }\r\nb';
    const m = matchSnippet(text, 'if (x) {\n  go();\n}\n\n');
    // the match is lines 2-4 and the text is the original (indented) file text
    expect(m).toEqual({ start: 2, end: 4, text: '  if (x) {\n    go();\n  }' });
    // an identical later run is not preferred over the first one
    expect(matchSnippet('z\nz\n', 'z')!.start).toBe(1);
  });

  it('does not match non-contiguous lines', () => {
    // lines 1 and 3 are not a contiguous run
    expect(matchSnippet('a\nb\nc', 'a\nc')).toBeNull();
  });
});

describe('normalisePath', () => {
  it('strips ./, a leading slash and a :N or :N-M suffix', () => {
    // the model may cite a path with a line range; it must still resolve to the sampled file
    expect(normalisePath(' ./src/a.ts:12-18 ')).toBe('src/a.ts');
    expect(normalisePath('/src/a.ts:3')).toBe('src/a.ts');
  });
});

describe('isSecretLike', () => {
  it('flags private keys, provider tokens and credential assignments, not ordinary code', () => {
    // credential-looking lines are never stored as evidence
    expect(isSecretLike('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
    expect(isSecretLike('const k = "ghp_abcdefghijklmnopqrstu";')).toBe(true);
    expect(isSecretLike('password: "hunter2hunter2"')).toBe(true);
    // normal code is fine
    expect(isSecretLike('const token = getToken();')).toBe(false);
  });
});

describe('isSecretLike — credential assignment forms (AC-24)', () => {
  it.each([
    'const apiKey = "abcd1234efgh";',
    'const cfg = { "api-key": "abcd1234efgh" };',
    'const password: string = "correct-horse-battery";',
    'password := "correct-horse-battery"',
    'headers["token"] = "abcd1234efgh";',
    'const password: string = "hunter2hunter2"',
    'apiKey: "9f8e7d6c5b4a"',
    'const token: string | null = "abcdefgh12"',
    'const SECRET: &str = "abcdefgh12"',
    'apiKey?: string = "abcdefgh12"',
    'const t: Record<string, string> = { token: "x" }; const secret: Map<string, string> = "abcdefgh12"',
  ])('flags %s', (line) => {
    // each spelling of a hard-coded credential is kept out of evidence
    expect(isSecretLike(line)).toBe(true);
  });

  it.each([
    'const tokenCount = 12345678;',
    'const label = "an ordinary long string";',
    'const password: string = getPassword();',
    'token: "short"',
    "return { tokens: usage.total, status: 'completed' };",
    "{ maxTokens: opts.max, model: 'claude-opus' }",
    '{ token: tok, message: "Session expired" }',
    "function load(token: string, mode = 'development') {",
  ])('does not flag %s', (line) => {
    // ordinary code and short or non-literal values stay usable as evidence
    expect(isSecretLike(line)).toBe(false);
  });
});

describe('groundCandidates', () => {
  it('keeps a grounded candidate with the real file text and line numbers', () => {
    const { kept, proposed, dropped } = run([cand({ evidence_path: './src/a.ts:2', evidence_snippet: '  export const x = 1;  ' })]);
    // evidence is replaced by the exact file text, lines from 1, category normalised
    expect(proposed).toBe(1);
    expect(dropped).toEqual(emptyDropCounts());
    expect(kept).toEqual([
      {
        rule: 'Use named exports',
        category: 'exports',
        evidencePath: 'src/a.ts',
        evidenceStartLine: 2,
        evidenceEndLine: 2,
        evidenceSnippet: 'export const x = 1;',
        confidence: 0.8,
      },
    ]);
  });

  it('drops each failure with its own reason and the counts add up to proposed - kept', () => {
    const { kept, dropped, proposed } = run([
      cand({ rule: '   ' }), // invalid
      cand({ rule: 'too long', evidence_snippet: Array.from({ length: SNIPPET_MAX_LINES + 1 }, (_, i) => `l${i}`).join('\n') }), // snippet_too_long
      cand({ rule: 'other file', evidence_path: 'src/ghost.ts' }), // path_not_sampled
      cand({ rule: 'invented', evidence_snippet: 'export const nope = 0;' }), // snippet_not_found
      cand({ rule: 'good' }),
    ]);
    // every reason is counted once and the one good candidate survives
    expect(kept.map((k) => k.rule)).toEqual(['good']);
    expect(dropped).toMatchObject({ invalid: 1, snippet_too_long: 1, path_not_sampled: 1, snippet_not_found: 1 });
    expect(Object.values(dropped).reduce((a, b) => a + b, 0) + kept.length).toBe(proposed);
  });

  it('drops evidence on a secret-like line as secret_like', () => {
    const secretFiles = [{ path: 'src/s.ts', text: 'const a = 1;\nconst key = "sk-abcdefghijklmnopqrstuvwxyz";\n' }];
    const out = groundCandidates(
      { candidates: [cand({ evidence_path: 'src/s.ts', evidence_snippet: 'const key = "sk-abcdefghijklmnopqrstuvwxyz";' })] },
      secretFiles,
      [],
    );
    // the secret never reaches storage or the UI
    expect(out.kept).toEqual([]);
    expect(out.dropped.secret_like).toBe(1);
  });

  it('drops a duplicate of a known rule, of an earlier candidate in the same scan, and of a known evidence span', () => {
    const known: KnownCandidate[] = [
      { rule: 'Prefer const.', confidence: 0.9, evidencePath: 'src/a.ts', evidenceStartLine: 3, evidenceEndLine: 3 },
    ];
    const { kept, dropped } = run(
      [
        cand({ rule: '  prefer   CONST ' }), // same normalised rule as a known one
        cand({ rule: 'first' }),
        cand({ rule: 'First!' , evidence_snippet: 'export const x = 1;' }), // same span as `first`
        cand({ rule: 'same span as known', evidence_snippet: 'export const y = 2;' }), // known span src/a.ts:3-3
      ],
      known,
    );
    // only the first fresh candidate is kept
    expect(kept.map((k) => k.rule)).toEqual(['first']);
    expect(dropped.duplicate).toBe(3);
  });

  it('keeps only the top MAX_KEPT by confidence and counts the rest as over_limit', () => {
    const many = Array.from({ length: MAX_KEPT + 3 }, (_, i) => cand({ rule: `rule ${i}`, evidence_snippet: 'export const x = 1;', evidence_path: `src/f${i}.ts`, confidence: i / 100 }));
    const manyFiles = many.map((c) => ({ path: c.evidence_path, text: 'export const x = 1;' }));
    const out = groundCandidates({ candidates: many }, manyFiles, []);
    // 23 survive grounding, the 20 most confident are kept
    expect(out.kept).toHaveLength(MAX_KEPT);
    expect(out.dropped.over_limit).toBe(3);
    expect(Math.min(...out.kept.map((k) => k.confidence))).toBeCloseTo(0.03);
  });
});

describe('validateModelOutput / classifyModelError', () => {
  it('rejects a whole output that breaches a count, length or range limit', () => {
    // a normal output passes
    expect(validateModelOutput({ candidates: [cand()] }).ok).toBe(true);
    // too many candidates, an over-long rule and a confidence outside 0..1 each invalidate the output
    expect(validateModelOutput({ candidates: Array.from({ length: MODEL_OUTPUT_MAX_CANDIDATES + 1 }, () => cand()) }).ok).toBe(false);
    expect(validateModelOutput({ candidates: [cand({ rule: 'x'.repeat(OUTPUT_RULE_MAX + 1) })] }).ok).toBe(false);
    expect(validateModelOutput({ candidates: [cand({ confidence: 1.2 })] }).ok).toBe(false);
  });

  it('maps a structured-output error to output_invalid and anything else to model_failed', () => {
    // a schema failure is reported differently from a transport failure
    expect(classifyModelError(new StructuredOutputError('bad', '{}'))).toBe('conventions_model_output_invalid');
    expect(classifyModelError(new Error('503'))).toBe('conventions_model_failed');
  });
});

describe('scan state', () => {
  const NOW = Date.parse('2026-12-10T10:00:00Z');
  const running = (ageMs: number): ScanRecord => ({
    id: 's1',
    status: 'running',
    startedAt: new Date(NOW - ageMs),
    finishedAt: null,
    sha: null,
    sampledFiles: 0,
    skippedFiles: 0,
    indexStatus: null,
    proposed: 0,
    kept: 0,
    dropped: emptyDropCounts(),
    error: null,
    provider: null,
    model: null,
    llmCalls: 0,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: null,
  });

  it('shows a running scan older than 90 s as failed with scan_interrupted, a younger one as running', () => {
    // a crashed server must not leave the UI polling forever
    expect(scanView(running(SCAN_STALE_MS + 1), NOW)).toMatchObject({ status: 'failed', error: 'scan_interrupted' });
    expect(scanView(running(SCAN_STALE_MS - 1), NOW).status).toBe('running');
  });

  it('is stale only when both SHAs are known and differ', () => {
    // no index or no earlier scan → never stale
    expect(isStale('a', 'b')).toBe(true);
    expect(isStale('a', 'a')).toBe(false);
    expect(isStale(null, 'b')).toBe(false);
    expect(isStale('a', undefined)).toBe(false);
    expect(isStale('a', '')).toBe(false);
  });
});
