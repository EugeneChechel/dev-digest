/** Pure helpers of the Overview tab. */
import type { FindingRecord } from "@devdigest/shared";

/** Active (not dismissed) CRITICAL findings: the blockers shown on the verdict banner. */
export function countBlockers(findings: Pick<FindingRecord, "severity" | "dismissed_at">[]): number {
  return findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
}
