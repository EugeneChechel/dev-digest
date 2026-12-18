import type { AgentColumn } from "@devdigest/shared";
import { DEFAULT_VIEW, VIEWS, type MultiAgentView } from "./constants";

/** Unknown or missing `?view=` → Columns. */
export function parseView(raw: string | null | undefined): MultiAgentView {
  return VIEWS.find((v) => v === raw) ?? DEFAULT_VIEW;
}

/** The column named by `?agent=` (a run id); an unknown id → the first column; none → null. */
export function resolveAgent(columns: AgentColumn[], raw: string | null | undefined): AgentColumn | null {
  return columns.find((c) => c.run_id === raw) ?? columns[0] ?? null;
}

/** The column whose trace `?trace=` names; an unknown id → null (sidebar closed). */
export function resolveTrace(columns: AgentColumn[], raw: string | null | undefined): AgentColumn | null {
  return raw ? (columns.find((c) => c.run_id === raw) ?? null) : null;
}

/** The query string after setting (string) or removing (null) the given params; others are kept. */
export function patchSearch(current: URLSearchParams, patch: Record<string, string | null>): string {
  const sp = new URLSearchParams(current.toString());
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) sp.delete(key);
    else sp.set(key, value);
  }
  return sp.toString();
}

/** Columns whose run is still going. */
export function runningColumns(columns: AgentColumn[]): AgentColumn[] {
  return columns.filter((c) => c.status === "running");
}

/** Time since the run started, never negative. */
export function elapsedMs(ranAt: string, now: number): number {
  const start = Date.parse(ranAt);
  return Number.isFinite(start) ? Math.max(0, now - start) : 0;
}

/** run id → status, the snapshot the next poll is compared with. */
export function statusSnapshot(columns: AgentColumn[]): Record<string, AgentColumn["status"]> {
  return Object.fromEntries(columns.map((c) => [c.run_id, c.status]));
}

/** Columns whose status differs from `prev`. No snapshot yet (first load) or a new run id → no change. */
export function statusChanges(
  prev: Record<string, AgentColumn["status"]> | null,
  columns: AgentColumn[],
): AgentColumn[] {
  if (!prev) return [];
  return columns.filter((c) => prev[c.run_id] != null && prev[c.run_id] !== c.status);
}

/** Distinct error texts of failed columns, in column order. */
export function failedErrors(columns: AgentColumn[]): string[] {
  const texts = columns.filter((c) => c.status === "failed" && c.error).map((c) => c.error as string);
  return [...new Set(texts)];
}

/** `file:line` (or `file:start-end`) of a finding. */
export function findingLocation(f: { file: string; start_line: number; end_line: number }): string {
  return f.end_line > f.start_line ? `${f.file}:${f.start_line}-${f.end_line}` : `${f.file}:${f.start_line}`;
}
