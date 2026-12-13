import type { IconName } from "@devdigest/ui";
import type { EvalCaseStatus } from "@devdigest/shared";

/** History checkboxes: Compare opens when exactly this many finished runs are selected (SPEC-22 AC-33). */
export const COMPARE_SELECTION = 2;

/** Icon and token colour of a case status; the text label always sits next to the icon (AC-47). */
export const CASE_STATUS_VIEW: Record<EvalCaseStatus, { icon: IconName; className: string }> = {
  pass: { icon: "CheckCircle", className: "text-ok" },
  fail: { icon: "XCircle", className: "text-crit" },
  errored: { icon: "AlertTriangle", className: "text-warn" },
  never_run: { icon: "Clock", className: "text-text-muted" },
};
