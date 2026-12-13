import type { EvalCompare, EvalCompareLabel, EvalRunSummary } from '@devdigest/shared';

/** Compare helpers (pure): per-case labels, metric deltas, dataset identity. */

export interface CompareCaseInput {
  case_id: string;
  name: string;
  passed: boolean;
}

/**
 * Label each case of two runs by case id (AC-52). Base order first, then the
 * cases only the head run has.
 */
export function labelCases(
  base: CompareCaseInput[],
  head: CompareCaseInput[],
): EvalCompare['cases'] {
  const headById = new Map(head.map((c) => [c.case_id, c]));
  const baseIds = new Set(base.map((c) => c.case_id));
  const out: EvalCompare['cases'] = [];
  for (const b of base) {
    const h = headById.get(b.case_id);
    let label: EvalCompareLabel;
    if (!h) label = 'only_base';
    else if (!b.passed && h.passed) label = 'fixed';
    else if (b.passed && !h.passed) label = 'regressed';
    else label = b.passed ? 'unchanged_pass' : 'unchanged_fail';
    out.push({ case_id: b.case_id, name: b.name, label });
  }
  for (const h of head) {
    if (!baseIds.has(h.case_id)) out.push({ case_id: h.case_id, name: h.name, label: 'only_head' });
  }
  return out;
}

function diffNullable(head: number | null, base: number | null): number | null {
  return head == null || base == null ? null : head - base;
}

/** Deltas head minus base; a metric unknown on either side is `null` (AC-51). */
export function metricDeltas(base: EvalRunSummary, head: EvalRunSummary): EvalCompare['deltas'] {
  return {
    recall: diffNullable(head.recall, base.recall),
    precision: diffNullable(head.precision, base.precision),
    citation_pass_rate: diffNullable(head.citation_pass_rate, base.citation_pass_rate),
    invalid_citations: head.invalid_citations - base.invalid_citations,
    cases_passed: head.cases_passed - base.cases_passed,
    cost_usd: diffNullable(head.cost_usd, base.cost_usd),
  };
}

/** Two runs used the same snapshot when their content hashes are equal (AC-53). */
export function sameDataset(base: { snapshot_hash: string }, head: { snapshot_hash: string }): boolean {
  return base.snapshot_hash === head.snapshot_hash;
}
