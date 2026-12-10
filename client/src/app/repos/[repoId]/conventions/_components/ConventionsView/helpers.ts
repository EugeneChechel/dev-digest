import type { ConventionCandidate, ConventionDropReason, ConventionScan } from "@devdigest/shared";
import { DROP_REASONS, KNOWN_SCAN_ERRORS } from "./constants";

export type CandidateFilter = "all" | "pending" | "accepted" | "rejected";

export interface CandidateCounts {
  all: number;
  pending: number;
  accepted: number;
  rejected: number;
  /** Accepted candidates that are not in any skill yet. */
  acceptedInNoSkill: number;
}

export function counts(candidates: ConventionCandidate[]): CandidateCounts {
  const out: CandidateCounts = { all: candidates.length, pending: 0, accepted: 0, rejected: 0, acceptedInNoSkill: 0 };
  for (const c of candidates) {
    out[c.status] += 1;
    if (c.status === "accepted" && !c.skill) out.acceptedInNoSkill += 1;
  }
  return out;
}

export function filterCandidates(candidates: ConventionCandidate[], filter: CandidateFilter): ConventionCandidate[] {
  return filter === "all" ? candidates : candidates.filter((c) => c.status === filter);
}

/** Which bulk buttons to show (SPEC-20 AC-33, AC-34). */
export function bulkActionsFor(c: CandidateCounts): { decide: boolean; deselect: boolean } {
  return { decide: c.pending > 0, deselect: c.pending === 0 && c.acceptedInNoSkill > 0 };
}

/** `errors.*` message key for a failed scan request (429 is matched by status). */
export function scanErrorKey(code: string | null | undefined, status?: number): string {
  if (status === 429) return "errors.rate_limited";
  if (code && (KNOWN_SCAN_ERRORS as readonly string[]).includes(code)) return `errors.${code}`;
  return "errors.generic";
}

/** `provider` from the `no_api_key` error details, when present. */
export function scanErrorProvider(details: unknown): string {
  if (details && typeof details === "object" && "provider" in details) {
    const p = (details as { provider?: unknown }).provider;
    if (typeof p === "string") return p;
  }
  return "";
}

/** The git ref evidence links point at: the scan commit, else the default branch. */
export function evidenceRef(scan: Pick<ConventionScan, "sha"> | null | undefined, defaultBranch: string): string {
  return scan?.sha || defaultBranch;
}

/** Drop reasons with a non-zero count, in display order, and their total. */
export function droppedBreakdown(dropped: ConventionScan["dropped"]): {
  total: number;
  reasons: { reason: ConventionDropReason; count: number }[];
} {
  const reasons = DROP_REASONS.map((reason) => ({ reason, count: dropped[reason] })).filter((r) => r.count > 0);
  return { total: reasons.reduce((n, r) => n + r.count, 0), reasons };
}

/**
 * `relativeTime` arguments for a scan time against the CURRENT clock. next-intl's own `now` is frozen
 * at page load, so a scan run later would read "in 46 minutes". Never in the future (server clock ahead).
 */
export function scanTime(iso: string, nowMs: number = Date.now()): [date: number, now: number] {
  return [Math.min(Date.parse(iso), nowMs), nowMs];
}
