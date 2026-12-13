/* Pure rules of the Eval Dashboard (SPEC-22 AC-40…AC-44). */
import type { EvalDashboard, EvalDashboardRow, EvalRunSummary } from "@devdigest/shared";
import { isActiveRunStatus } from "@/lib/eval";

/** Nothing to show: no agent has an eval set and there are no runs. */
export function isDashboardEmpty(d: EvalDashboard): boolean {
  return d.agents.length === 0 && d.recent_runs.length === 0;
}

/** Run whose metrics a row shows: the latest run when it finished, else the latest finished one. */
export function metricsRun(row: EvalDashboardRow): EvalRunSummary | null {
  return row.latest_done_run ?? null;
}

export function runInProgress(row: EvalDashboardRow): boolean {
  return isActiveRunStatus(row.latest_run?.status);
}

/** Enter or Space on a focused row opens it. */
export function isActivationKey(key: string): boolean {
  return key === "Enter" || key === " ";
}
