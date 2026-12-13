import type { EvalExpectation, EvalMatchLabel, Finding } from '@devdigest/shared';
import type { CaseOutcome, LabelledFinding, StoredCaseResult } from '../types.js';

/**
 * Mechanical scorer (pure, no model, no network; AC-43). A grounded finding
 * matches an expectation when the file paths are equal and the inclusive line
 * ranges share at least one line (AC-44).
 */

function matches(f: Pick<Finding, 'file' | 'start_line' | 'end_line'>, e: EvalExpectation): boolean {
  if (f.file !== e.file) return false;
  const fLo = Math.min(f.start_line, f.end_line);
  const fHi = Math.max(f.start_line, f.end_line);
  return fLo <= e.end_line && e.start_line <= fHi;
}

export interface CaseScore {
  passed: boolean;
  result: StoredCaseResult;
}

/**
 * Score one case. Expectations are visited in stored order; each `must_find`
 * takes the first not yet matched grounded finding in model output order
 * (AC-45). A finding that is not a TP but hits a `must_not_flag` is a false
 * positive (AC-46); any other is unlabelled (AC-47). Every dropped finding is
 * one invalid citation and never a match (AC-48).
 */
export function scoreCase(
  grounded: Finding[],
  dropped: { finding: Finding; reason: string }[],
  expectations: EvalExpectation[],
): CaseScore {
  const taken = new Set<number>();
  let found = 0;
  let mustFindTotal = 0;
  for (const e of expectations) {
    if (e.kind !== 'must_find') continue;
    mustFindTotal++;
    const idx = grounded.findIndex((f, i) => !taken.has(i) && matches(f, e));
    if (idx >= 0) {
      taken.add(idx);
      found++;
    }
  }
  const mustNot = expectations.filter((e) => e.kind === 'must_not_flag');
  let falsePositives = 0;
  let unlabelled = 0;
  const findings: LabelledFinding[] = grounded.map((f, i) => {
    let label: EvalMatchLabel;
    if (taken.has(i)) label = 'tp';
    else if (mustNot.some((e) => matches(f, e))) label = 'fp';
    else label = 'unlabelled';
    if (label === 'fp') falsePositives++;
    if (label === 'unlabelled') unlabelled++;
    return { ...f, label };
  });
  return {
    passed: found === mustFindTotal && falsePositives === 0,
    result: {
      found,
      must_find_total: mustFindTotal,
      false_positives: falsePositives,
      unlabelled,
      grounded: grounded.length,
      invalid_citations: dropped.length,
      findings,
      dropped,
    },
  };
}

export interface RunAggregate {
  casesPassed: number;
  casesErrored: number;
  recall: number | null;
  precision: number | null;
  citationPassRate: number | null;
  invalidCitations: number;
  unlabelled: number;
  costUsd: number | null;
  status: 'done' | 'failed';
  error: string | null;
}

function ratio(num: number, den: number): number | null {
  return den === 0 ? null : num / den;
}

/**
 * Run aggregates over the finished cases (AC-36, AC-37, AC-50). Rates use
 * scored cases only; cost is the sum over scored cases, `null` when any is
 * unknown (A-5). `failed` when no case was scored.
 */
export function aggregateRun(outcomes: CaseOutcome[]): RunAggregate {
  const scored = outcomes.filter((o) => o.status === 'scored' && o.result);
  let tp = 0;
  let fp = 0;
  let mustFind = 0;
  let grounded = 0;
  let invalid = 0;
  let unlabelled = 0;
  let cost: number | null = 0;
  for (const o of scored) {
    const r = o.result!;
    tp += r.found;
    fp += r.false_positives;
    mustFind += r.must_find_total;
    grounded += r.grounded;
    invalid += r.invalid_citations;
    unlabelled += r.unlabelled;
    cost = cost == null || o.costUsd == null ? null : cost + o.costUsd;
  }
  const firstError = outcomes.find((o) => o.status === 'errored')?.error ?? null;
  const failed = scored.length === 0;
  return {
    casesPassed: outcomes.filter((o) => o.passed).length,
    casesErrored: outcomes.filter((o) => o.status === 'errored').length,
    recall: ratio(tp, mustFind),
    precision: ratio(tp, tp + fp),
    citationPassRate: ratio(grounded, grounded + invalid),
    invalidCitations: invalid,
    unlabelled,
    costUsd: failed ? null : cost,
    status: failed ? 'failed' : 'done',
    error: failed ? (firstError ?? 'no case was scored') : null,
  };
}
