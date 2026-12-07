import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { mergeModelFindings, CONSENSUS_LINE_TOLERANCE } from '../src/index.js';

function f(over: Partial<Finding> = {}): Finding {
  return {
    id: 'f1',
    severity: 'WARNING',
    category: 'bug',
    title: 'Null check missing on user lookup',
    file: 'src/users.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'r',
    confidence: 0.6,
    ...over,
  } as Finding;
}

describe('mergeModelFindings', () => {
  it('returns an empty list for no input', () => {
    expect(mergeModelFindings([])).toEqual([]);
    expect(mergeModelFindings([{ model: 'a', findings: [] }])).toEqual([]);
  });

  it('merges the same issue from two models and marks it agreed', () => {
    const out = mergeModelFindings([
      { model: 'openai/x', findings: [f()] },
      { model: 'deepseek/y', findings: [f({ title: 'Missing null check in user lookup', start_line: 11 })] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.models).toEqual(['openai/x', 'deepseek/y']);
    expect(out[0]!.agreed).toBe(true);
  });

  it('keeps findings in different files apart', () => {
    const out = mergeModelFindings([
      { model: 'a', findings: [f()] },
      { model: 'b', findings: [f({ file: 'src/other.ts' })] },
    ]);
    expect(out).toHaveLength(2);
    expect(out.every((m) => !m.agreed)).toBe(true);
  });

  it('honours the line tolerance boundary', () => {
    const near = f({ start_line: 12 + CONSENSUS_LINE_TOLERANCE, end_line: 20 });
    const far = f({ start_line: 12 + CONSENSUS_LINE_TOLERANCE + 1, end_line: 20 });
    expect(mergeModelFindings([{ model: 'a', findings: [f()] }, { model: 'b', findings: [near] }])).toHaveLength(1);
    expect(mergeModelFindings([{ model: 'a', findings: [f()] }, { model: 'b', findings: [far] }])).toHaveLength(2);
  });

  it('matches on shared category even when titles differ', () => {
    const out = mergeModelFindings([
      { model: 'a', findings: [f()] },
      { model: 'b', findings: [f({ title: 'Crash when record absent' })] },
    ]);
    expect(out).toHaveLength(1);
  });

  it('does not match different titles in different categories', () => {
    const out = mergeModelFindings([
      { model: 'a', findings: [f()] },
      { model: 'b', findings: [f({ title: 'Slow loop over rows', category: 'perf' })] },
    ]);
    expect(out).toHaveLength(2);
  });

  it('collapses duplicates within one model without marking agreement', () => {
    const out = mergeModelFindings([{ model: 'a', findings: [f(), f({ id: 'f2' })] }]);
    expect(out).toHaveLength(1);
    expect(out[0]!.models).toEqual(['a']);
    expect(out[0]!.agreed).toBe(false);
  });

  it('keeps the highest severity and the max confidence', () => {
    const out = mergeModelFindings([
      { model: 'a', findings: [f({ severity: 'SUGGESTION', confidence: 0.9 })] },
      { model: 'b', findings: [f({ severity: 'CRITICAL', confidence: 0.5, title: 'Null check missing on user lookup!' })] },
    ]);
    expect(out[0]!.severity).toBe('CRITICAL');
    expect(out[0]!.title).toBe('Null check missing on user lookup!');
    expect(out[0]!.confidence).toBe(0.9);
  });

  it('normalises a/ b/ ./ path prefixes', () => {
    const out = mergeModelFindings([
      { model: 'a', findings: [f({ file: 'b/src/users.ts' })] },
      { model: 'b', findings: [f({ file: './src/users.ts' })] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.file).toBe('src/users.ts');
  });

  it('sorts agreed first, then severity, file, line', () => {
    const out = mergeModelFindings([
      {
        model: 'a',
        findings: [
          f({ file: 'z.ts', severity: 'CRITICAL', category: 'security', title: 'Injection risk' }),
          f({ file: 'b.ts', start_line: 50, end_line: 50, severity: 'SUGGESTION', category: 'style', title: 'Rename var' }),
          f({ file: 'a.ts', start_line: 5, end_line: 5, severity: 'SUGGESTION', category: 'style', title: 'Rename thing' }),
        ],
      },
      { model: 'b', findings: [f({ file: 'b.ts', start_line: 50, end_line: 50, severity: 'SUGGESTION', category: 'style', title: 'Rename var' })] },
    ]);
    expect(out.map((m) => m.file)).toEqual(['b.ts', 'z.ts', 'a.ts']);
  });
});
