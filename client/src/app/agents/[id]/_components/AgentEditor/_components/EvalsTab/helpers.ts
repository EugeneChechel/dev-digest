/* Pure rules of the Evals tab (SPEC-22): no React, no hooks. */
import type { EvalDashboard, EvalExpectation, EvalRunSummary } from "@devdigest/shared";
import { isActiveRunStatus } from "@/lib/eval";
import { COMPARE_SELECTION } from "./constants";

const byNewest = (a: EvalRunSummary, b: EvalRunSummary) => Date.parse(b.created_at) - Date.parse(a.created_at);

/** The run that is queued or running, if any (the tab resumes polling it after a reload, AC-24). */
export function activeRunOf(runs: readonly EvalRunSummary[]): EvalRunSummary | null {
  return [...runs].sort(byNewest).find((r) => isActiveRunStatus(r.status)) ?? null;
}

/** Finished runs, newest first. */
export function doneRuns(runs: readonly EvalRunSummary[]): EvalRunSummary[] {
  return runs.filter((r) => r.status === "done").sort(byNewest);
}

export interface MetricDeltas {
  recall: number | null;
  precision: number | null;
  citation_pass_rate: number | null;
  cases_passed: number | null;
}

const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);

/** Latest finished run against the one before it; `null` fields have nothing to compare (AC-19). */
export function metricDeltas(latest: EvalRunSummary | null, previous: EvalRunSummary | null): MetricDeltas | null {
  if (!latest || !previous) return null;
  return {
    recall: diff(latest.recall, previous.recall),
    precision: diff(latest.precision, previous.precision),
    citation_pass_rate: diff(latest.citation_pass_rate, previous.citation_pass_rate),
    cases_passed: latest.cases_passed - previous.cases_passed,
  };
}

export function expectationCounts(expectations: readonly EvalExpectation[]): { mustFind: number; mustNot: number } {
  const mustFind = expectations.filter((e) => e.kind === "must_find").length;
  return { mustFind, mustNot: expectations.length - mustFind };
}

/** One model call per case is the lower bound; map-reduce and auto make more (A-7). */
export function modelCallsLowerBound(caseCount: number): number {
  return caseCount;
}

/** Run progress in percent (0 when nothing is planned). */
export function runPercent(finished: number, total: number): number {
  return total > 0 ? Math.round((finished / total) * 100) : 0;
}

export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Drop selected ids that no longer exist or are not finished. */
export function pruneSelection(ids: readonly string[], runs: readonly EvalRunSummary[]): string[] {
  const done = new Set(doneRuns(runs).map((r) => r.id));
  return ids.filter((id) => done.has(id));
}

/** Exactly two finished runs → `{ base: older, head: newer }`; anything else → `null` (AC-33). */
export function comparePair(
  ids: readonly string[],
  runs: readonly EvalRunSummary[],
): { base: EvalRunSummary; head: EvalRunSummary } | null {
  if (ids.length !== COMPARE_SELECTION) return null;
  const picked = ids.map((id) => runs.find((r) => r.id === id));
  if (picked.some((r) => !r || r.status !== "done")) return null;
  const [older, newer] = (picked as EvalRunSummary[]).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return { base: older!, head: newer! };
}

/** Stale flag of one agent from the dashboard payload (A-10). */
export function isStaleFor(dashboard: EvalDashboard | undefined, agentId: string): boolean {
  return !!dashboard?.agents.find((row) => row.agent_id === agentId)?.stale;
}

/** One point of the metric trend: a finished run, oldest first. */
export interface TrendPoint {
  id: string;
  /** 1-based run number in the chart. */
  n: number;
  created_at: string;
  recall: number | null;
  precision: number | null;
  citation: number | null;
  model: string;
  provider: string;
  agent_version: number;
  dataset_version: number;
  snapshot_hash: string;
  cost_usd: number | null;
  case_count: number;
  cases_passed: number;
  /** The eval set differs from the previous point's: the two are not directly comparable. */
  datasetChanged: boolean;
}

/** Finished runs as trend points, oldest first, each flagged when its eval set changed. */
export function trendPoints(runs: readonly EvalRunSummary[]): TrendPoint[] {
  const done = doneRuns(runs).reverse();
  return done.map((r, i) => ({
    id: r.id,
    n: i + 1,
    created_at: r.created_at,
    recall: r.recall,
    precision: r.precision,
    citation: r.citation_pass_rate,
    model: r.model,
    provider: r.provider,
    agent_version: r.agent_version,
    dataset_version: r.dataset_version,
    snapshot_hash: r.snapshot_hash,
    cost_usd: r.cost_usd,
    case_count: r.case_count,
    cases_passed: r.cases_passed,
    datasetChanged: i > 0 && done[i - 1]!.snapshot_hash !== r.snapshot_hash,
  }));
}

/** Distinct eval set versions in the trend, in order of first use. */
export function trendDatasetVersions(points: readonly TrendPoint[]): number[] {
  return [...new Set(points.map((p) => p.dataset_version))];
}
