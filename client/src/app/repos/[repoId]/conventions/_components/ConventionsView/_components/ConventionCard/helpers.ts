import type { ConventionCandidate } from "@devdigest/shared";
import { CONVENTION_RULE_MAX } from "@/lib/conventions";
import { githubBlobUrl } from "@/lib/github-urls";

/** `path:start-end` evidence label; lines are omitted when the candidate has none. */
export function evidenceLabel(c: Pick<ConventionCandidate, "evidence_path" | "evidence_start_line" | "evidence_end_line">): string {
  const { evidence_path: path, evidence_start_line: start, evidence_end_line: end } = c;
  if (start == null) return path;
  return `${path}:${start}-${end ?? start}`;
}

/** GitHub blob link pinned to the scan commit (or the default branch), segments URL-encoded. */
export function evidenceHref(
  fullName: string,
  gitRef: string,
  c: Pick<ConventionCandidate, "evidence_path" | "evidence_start_line" | "evidence_end_line">,
): string {
  return githubBlobUrl(fullName, gitRef, c.evidence_path, c.evidence_start_line ?? undefined, c.evidence_end_line ?? undefined);
}

/** Confidence 0–1 as a whole percent for the meter. */
export function percent(confidence: number): number {
  return Math.round(Math.min(1, Math.max(0, confidence)) * 100);
}

/** An edited rule can be saved when it is 1–500 characters after trimming. */
export function canSaveRule(text: string): boolean {
  const n = text.trim().length;
  return n >= 1 && n <= CONVENTION_RULE_MAX;
}
