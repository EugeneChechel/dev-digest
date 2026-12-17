/* helpers.ts — pure rules of the agent choice (SPEC-24 AC-3…AC-11): default and "Select all"
   selection, the estimate total and the run-button state. No React. */
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import { MAX_AGENTS_PER_RUN } from "@/lib/multi-agent";

type PickerAgent = Pick<Agent, "id" | "enabled">;

/** The agents "Select all" ticks: enabled ones, up to the first MAX_AGENTS_PER_RUN in list order. */
export function selectAllIds(agents: PickerAgent[]): string[] {
  return agents.filter((a) => a.enabled).slice(0, MAX_AGENTS_PER_RUN).map((a) => a.id);
}

/** True when `selected` is exactly the set "Select all" would tick (and not empty). */
export function isSelectAllState(selected: string[], agents: PickerAgent[]): boolean {
  const all = selectAllIds(agents);
  return all.length > 0 && all.length === selected.length && all.every((id) => selected.includes(id));
}

/** An estimate counts as known for an agent when it has a duration or a cost. */
export function hasEstimate(e: AgentRunEstimate | undefined): e is AgentRunEstimate {
  return !!e && (e.duration_ms != null || e.cost_usd != null);
}

export interface EstimateTotal {
  /** Longest known duration of the ticked agents (they run in parallel). */
  durationMs: number | null;
  /** Sum of the known costs. */
  costUsd: number | null;
  /** Ticked agents with an unknown duration or cost. */
  notIncluded: number;
}

/** Total for the ticked agents, or null when none of them has an estimate. */
export function totalEstimate(selected: string[], estimates: AgentRunEstimate[] | undefined): EstimateTotal | null {
  const byAgent = new Map((estimates ?? []).map((e) => [e.agent_id, e]));
  let durationMs: number | null = null;
  let costUsd: number | null = null;
  let notIncluded = 0;
  let any = false;
  for (const id of selected) {
    const e = byAgent.get(id);
    if (hasEstimate(e)) any = true;
    if (e?.duration_ms == null || e.cost_usd == null) notIncluded += 1;
    if (e?.duration_ms != null) durationMs = Math.max(durationMs ?? 0, e.duration_ms);
    if (e?.cost_usd != null) costUsd = (costUsd ?? 0) + e.cost_usd;
  }
  return any ? { durationMs, costUsd, notIncluded } : null;
}

/** Why the run button is disabled, or null when it is usable. */
export function runBlock(count: number, hasPr: boolean, pending: boolean): "none" | "tooMany" | "noPr" | "pending" | null {
  if (!hasPr) return "noPr";
  if (pending) return "pending";
  if (count === 0) return "none";
  if (count > MAX_AGENTS_PER_RUN) return "tooMany";
  return null;
}
