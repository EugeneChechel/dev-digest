import type { AgentColumn, Conflict, ConflictTake } from "@devdigest/shared";

/** What the block shows instead of (or with) the groups. */
export type BlockState =
  | { kind: "waiting"; count: number }
  | { kind: "needTwo" }
  | { kind: "groups"; groups: Conflict[] }
  | { kind: "agree" }
  | { kind: "noFindings" };

/** An agent "has a review" once its verdict is known (a run with no verdict has no result). */
export function reviewedCount(columns: AgentColumn[]): number {
  return columns.filter((c) => c.verdict != null).length;
}

/**
 * Decide the block: waiting while any run goes, then "need two" below two reviews, otherwise the groups
 * (only disagreements when `onlyConflicts`); an empty list says the agents agree, or that nobody found anything.
 */
export function blockState(columns: AgentColumn[], conflicts: Conflict[], onlyConflicts: boolean): BlockState {
  const running = columns.filter((c) => c.status === "running").length;
  if (running > 0) return { kind: "waiting", count: running };
  if (reviewedCount(columns) < 2) return { kind: "needTwo" };
  const groups = onlyConflicts ? conflicts.filter((g) => g.disagreement) : conflicts;
  if (groups.length > 0) return { kind: "groups", groups };
  return columns.some((c) => c.findings.length > 0) ? { kind: "agree" } : { kind: "noFindings" };
}

/** True when the take has findings and every one of them is dismissed. */
export function isTakeDismissed(take: ConflictTake, columns: AgentColumn[]): boolean {
  if (take.finding_ids.length === 0) return false;
  const findings = columns.find((c) => c.run_id === take.run_id)?.findings ?? [];
  const mine = findings.filter((f) => take.finding_ids.includes(f.id));
  return mine.length > 0 && mine.every((f) => !!f.dismissed_at);
}
