// Covers:
//   - a finding on the same file sharing at least one line with a must_find is a true positive (inclusive range)
//   - a finding one line past the expectation, or on another file, does not match
//   - one finding satisfies only one must_find; the extra finding is unlabelled
//   - a finding on a must_not_flag range is a false positive and fails the case
//   - an unlabelled finding does not fail the case
//   - every dropped finding counts as one invalid citation and never matches
//   - run aggregates: recall / precision / citation rate, null on a zero denominator
//   - run cost is the sum over scored cases and null when any scored case has unknown cost
//   - a run with no scored case is failed and keeps the first case error
//   - scoring 200 findings x 20 expectations stays under 50 ms
// The scorer is pure: no model, no clock, no I/O, so there is nothing to freeze or double.
import { describe, it, expect } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import { aggregateRun, scoreCase } from '../src/modules/evals/domain/scoring.js';
import type { CaseOutcome, StoredCaseResult } from '../src/modules/evals/types.js';

function finding(id: string, file: string, start: number, end = start): Finding {
  return {
    id,
    severity: 'WARNING',
    category: 'bug',
    title: `finding ${id}`,
    file,
    start_line: start,
    end_line: end,
    rationale: 'r',
    confidence: 0.9,
    kind: 'finding',
  };
}

function exp(kind: EvalExpectation['kind'], file: string, start: number, end = start): EvalExpectation {
  return { kind, file, start_line: start, end_line: end };
}

describe('scoreCase', () => {
  it('matches on a shared line (inclusive) and rejects the next line and other files', () => {
    const expectations = [exp('must_find', 'a.ts', 10, 12)];

    const edge = scoreCase([finding('f1', 'a.ts', 12, 15)], [], expectations);
    // a finding whose first line equals the expectation's last line still matches
    expect(edge.result.findings[0]!.label).toBe('tp');
    expect(edge.passed).toBe(true);

    const past = scoreCase([finding('f2', 'a.ts', 13, 15)], [], expectations);
    // a finding starting one line after the expectation does not match
    expect(past.result.findings[0]!.label).toBe('unlabelled');
    expect(past.passed).toBe(false);

    const other = scoreCase([finding('f3', 'b.ts', 10, 12)], [], expectations);
    // the same lines on another file do not match
    expect(other.result.found).toBe(0);
  });

  it('lets one finding satisfy only one must_find', () => {
    const score = scoreCase(
      [finding('f1', 'a.ts', 10)],
      [],
      [exp('must_find', 'a.ts', 10), exp('must_find', 'a.ts', 10)],
    );
    // two expectations on the same lines need two findings; one finding finds one
    expect(score.result.found).toBe(1);
    // the case is not passed while a must_find is missing
    expect(score.passed).toBe(false);
  });

  it('gives the first finding in output order to the expectation', () => {
    const score = scoreCase(
      [finding('first', 'a.ts', 10), finding('second', 'a.ts', 10)],
      [],
      [exp('must_find', 'a.ts', 10)],
    );
    // the earlier finding is the true positive, the later one is unlabelled
    expect(score.result.findings.map((f) => f.label)).toEqual(['tp', 'unlabelled']);
    // an unlabelled finding does not fail the case
    expect(score.passed).toBe(true);
    expect(score.result.unlabelled).toBe(1);
  });

  it('marks a finding on a must_not_flag range as a false positive that fails the case', () => {
    const score = scoreCase(
      [finding('f1', 'a.ts', 10), finding('f2', 'a.ts', 50)],
      [],
      [exp('must_find', 'a.ts', 10), exp('must_not_flag', 'a.ts', 48, 52)],
    );
    // the must_find is satisfied but the flagged must_not_flag range is a false positive
    expect(score.result.false_positives).toBe(1);
    expect(score.result.findings.map((f) => f.label)).toEqual(['tp', 'fp']);
    // any false positive fails the case
    expect(score.passed).toBe(false);
  });

  it('counts each dropped finding as an invalid citation and never matches it', () => {
    const dropped = [
      { finding: finding('d1', 'a.ts', 10), reason: 'line not in diff' },
      { finding: finding('d2', 'a.ts', 10), reason: 'line not in diff' },
    ];
    const score = scoreCase([], dropped, [exp('must_find', 'a.ts', 10)]);
    // two dropped findings are two invalid citations
    expect(score.result.invalid_citations).toBe(2);
    // a dropped finding on the expected lines still does not satisfy it
    expect(score.result.found).toBe(0);
    expect(score.passed).toBe(false);
  });

  it('passes a case that has only must_not_flag expectations and no findings', () => {
    const score = scoreCase([], [], [exp('must_not_flag', 'a.ts', 1)]);
    // nothing to find and nothing flagged is a pass
    expect(score.passed).toBe(true);
    expect(score.result.must_find_total).toBe(0);
  });

  it('scores 200 findings against 20 expectations in under 50 ms', () => {
    const findings = Array.from({ length: 200 }, (_, i) => finding(`f${i}`, 'a.ts', i + 1));
    const expectations = Array.from({ length: 20 }, (_, i) =>
      exp(i % 2 ? 'must_not_flag' : 'must_find', 'a.ts', i * 10 + 1, i * 10 + 3),
    );
    const t0 = performance.now();
    scoreCase(findings, [], expectations);
    const elapsed = performance.now() - t0;
    // the scorer meets the NFR-1 budget at the maximum case size
    expect(elapsed).toBeLessThan(50);
  });
});

function result(over: Partial<StoredCaseResult>): StoredCaseResult {
  return {
    found: 0,
    must_find_total: 0,
    false_positives: 0,
    unlabelled: 0,
    grounded: 0,
    invalid_citations: 0,
    findings: [],
    dropped: [],
    ...over,
  };
}

function scored(over: Partial<StoredCaseResult>, passed: boolean, costUsd: number | null = 0.1): CaseOutcome {
  return {
    status: 'scored',
    passed,
    result: result(over),
    tokensIn: 1,
    tokensOut: 1,
    costUsd,
    durationMs: 1,
    error: null,
  };
}

const errored = (error: string): CaseOutcome => ({
  status: 'errored',
  passed: false,
  result: null,
  tokensIn: 0,
  tokensOut: 0,
  costUsd: null,
  durationMs: 1,
  error,
});

describe('aggregateRun', () => {
  it('computes recall, precision and citation pass rate over scored cases only', () => {
    const agg = aggregateRun([
      scored({ found: 1, must_find_total: 2, false_positives: 1, grounded: 3, invalid_citations: 1, unlabelled: 1 }, false),
      scored({ found: 1, must_find_total: 1, grounded: 1 }, true),
      errored('boom'),
    ]);
    // recall = tp / must_find
    expect(agg.recall).toBeCloseTo(2 / 3);
    // precision = tp / (tp + fp)
    expect(agg.precision).toBeCloseTo(2 / 3);
    // citation pass rate = grounded / (grounded + invalid)
    expect(agg.citationPassRate).toBeCloseTo(4 / 5);
    // counts add up and the errored case is counted separately
    expect(agg).toMatchObject({ casesPassed: 1, casesErrored: 1, invalidCitations: 1, unlabelled: 1, status: 'done' });
  });

  it('reports null rates when the denominator is zero', () => {
    const agg = aggregateRun([scored({}, true)]);
    // no must_find, no findings: the rates are unknown, not 0 or 1
    expect(agg.recall).toBeNull();
    expect(agg.precision).toBeNull();
    expect(agg.citationPassRate).toBeNull();
  });

  it('sums cost and makes it null when any scored case has unknown cost', () => {
    const known = aggregateRun([scored({}, true, 0.25), scored({}, true, 0.5)]);
    // cost is the sum over scored cases
    expect(known.costUsd).toBeCloseTo(0.75);

    const unknown = aggregateRun([scored({}, true, 0.25), scored({}, true, null)]);
    // one unknown cost makes the run cost unknown
    expect(unknown.costUsd).toBeNull();
  });

  it('fails a run with no scored case and keeps the first case error', () => {
    const agg = aggregateRun([errored('first'), errored('second')]);
    // nothing was scored: failed, with the first error and no cost
    expect(agg).toMatchObject({ status: 'failed', error: 'first', costUsd: null });
  });
});
