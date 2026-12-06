/** Constants for the INTENT card (M3). Types come from shared via `import type` only. */
import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";

/** Badge colours of the confidence level (runtime values for the `Badge` primitive). */
export const CONFIDENCE_TONE: Record<IntentConfidence, { color: string; bg: string }> = {
  high: { color: "var(--ok)", bg: "var(--ok-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  low: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
};

/** Display order of intent sources by status: used first, skipped last. */
export const SOURCE_STATUS_ORDER: IntentSourceStatus[] = ["used", "referenced", "unreachable", "skipped"];
