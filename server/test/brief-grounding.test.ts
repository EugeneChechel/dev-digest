/**
 * T3 — grounding and validation of the model output (SPEC-17 AC-27…AC-35, AC-38).
 * Note: items over the 6/8 cap count in `dropped` together with ungrounded ones (A-13, Y-4).
 */
import { describe, it, expect } from 'vitest';
import { groundBrief, normalizePath } from '../src/modules/brief/domain/grounding.js';
import { classifyModelError, validateModelOutput, type BriefModelOutput } from '../src/modules/brief/domain/model-output.js';
import { StructuredOutputError } from '@devdigest/reviewer-core';

const risk = (over: Partial<BriefModelOutput['risks'][number]> = {}): BriefModelOutput['risks'][number] => ({
  kind: 'auth',
  title: 't',
  explanation: 'e',
  severity: 'high',
  file_refs: ['src/a.ts'],
  ...over,
});
const out = (over: Partial<BriefModelOutput> = {}): BriefModelOutput => ({
  summary: 's',
  risks: [],
  review_focus: [],
  ...over,
});
const ctx = {
  allowedRiskPaths: new Set(['src/a.ts', 'src/blast-only.ts', 'src/Case.ts']),
  focusRanges: new Map<string, { start: number; end: number }[] | null>([
    ['src/a.ts', [{ start: 10, end: 13 }, { start: 40, end: 42 }]],
    ['src/binary.png', null],
  ]),
};

describe('normalizePath', () => {
  it('strips a leading ./ or / and a trailing :N or :N-M', () => {
    expect(normalizePath('./src/a.ts')).toBe('src/a.ts');
    expect(normalizePath('/src/a.ts:12')).toBe('src/a.ts');
    expect(normalizePath(' src/a.ts:12-18 ')).toBe('src/a.ts');
  });
});

describe('risks', () => {
  it('normalises paths, matches case-sensitively, drops unknown paths and a risk left with none, counts dropped', () => {
    const g = groundBrief(
      out({
        risks: [
          risk({ file_refs: ['./src/a.ts:12-18', 'src/ghost.ts', 'src/a.ts'] }),
          risk({ title: 'ghost only', file_refs: ['src/ghost.ts'] }),
          risk({ title: 'case', file_refs: ['src/case.ts'] }),
        ],
      }),
      ctx,
    );
    expect(g.risks).toHaveLength(1);
    expect(g.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(g.dropped.risks).toBe(2);
  });

  it('an unknown kind becomes `other`, a known kind is kept', () => {
    const g = groundBrief(out({ risks: [risk({ kind: 'db_migration' }), risk({ kind: 'security' })] }), ctx);
    expect(g.risks.map((r) => r.kind)).toEqual(['other', 'security']);
  });

  it('keeps the first 6 in the model order; the rest is dropped', () => {
    const risks = Array.from({ length: 8 }, (_, i) => risk({ title: `r${i}` }));
    const g = groundBrief(out({ risks }), ctx);
    expect(g.risks.map((r) => r.title)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    expect(g.dropped.risks).toBe(2);
  });
});

describe('review focus', () => {
  it('keeps items on a PR file inside a new-side range (edges inclusive), in the model order', () => {
    const g = groundBrief(
      out({
        review_focus: [
          { file: 'src/a.ts', line: 42, reason: 'x' },
          { file: './src/a.ts', line: 10, reason: 'y' },
        ],
      }),
      ctx,
    );
    expect(g.review_focus.map((f) => [f.file, f.line])).toEqual([['src/a.ts', 42], ['src/a.ts', 10]]);
    expect(g.dropped.review_focus).toBe(0);
  });

  it('drops a line outside every range, a blast-only file, and a file without line data', () => {
    const g = groundBrief(
      out({
        review_focus: [
          { file: 'src/a.ts', line: 14, reason: 'gap' },
          { file: 'src/blast-only.ts', line: 1, reason: 'not in PR' },
          { file: 'src/binary.png', line: 1, reason: 'no patch' },
        ],
      }),
      ctx,
    );
    expect(g.review_focus).toEqual([]);
    expect(g.dropped.review_focus).toBe(3);
  });

  it('keeps the first 8; the rest is dropped', () => {
    const review_focus = Array.from({ length: 10 }, () => ({ file: 'src/a.ts', line: 11, reason: 'r' }));
    const g = groundBrief(out({ review_focus }), ctx);
    expect(g.review_focus).toHaveLength(8);
    expect(g.dropped.review_focus).toBe(2);
  });
});

describe('validateModelOutput / classifyModelError', () => {
  it('a limit breach (summary 601, title 201, explanation 601, reason 201, line 0) is invalid; a count over the cap is not', () => {
    expect(validateModelOutput(out({ summary: 'x'.repeat(600) })).ok).toBe(true);
    expect(validateModelOutput(out({ summary: 'x'.repeat(601) })).ok).toBe(false);
    expect(validateModelOutput(out({ risks: [risk({ title: 'x'.repeat(201) })] })).ok).toBe(false);
    expect(validateModelOutput(out({ risks: [risk({ explanation: 'x'.repeat(601) })] })).ok).toBe(false);
    expect(validateModelOutput(out({ review_focus: [{ file: 'a', line: 1, reason: 'x'.repeat(201) }] })).ok).toBe(false);
    expect(validateModelOutput(out({ review_focus: [{ file: 'a', line: 0, reason: 'r' }] })).ok).toBe(false);
    expect(validateModelOutput(out({ risks: Array.from({ length: 9 }, () => risk()) })).ok).toBe(true);
    // Items beyond the cap are dropped by grounding, so their breaches do not invalidate the output (CR-3).
    const extraRisks = [...Array.from({ length: 6 }, () => risk()), risk({ title: 'x'.repeat(201) })];
    expect(validateModelOutput(out({ risks: extraRisks })).ok).toBe(true);
    const okFocus = { file: 'a', line: 1, reason: 'r' };
    const extraFocus = [...Array.from({ length: 8 }, () => okFocus), { file: 'a', line: 0, reason: 'x'.repeat(201) }];
    expect(validateModelOutput(out({ review_focus: extraFocus })).ok).toBe(true);
    expect(validateModelOutput(out({ risks: [...extraRisks.slice(0, 5), risk({ title: 'x'.repeat(201) })] })).ok).toBe(false);
  });

  it('a structured-output failure is brief_model_output_invalid; any other error is brief_model_failed', () => {
    expect(classifyModelError(new StructuredOutputError('bad', '{}'))).toBe('brief_model_output_invalid');
    expect(classifyModelError(new Error('network'))).toBe('brief_model_failed');
  });
});
