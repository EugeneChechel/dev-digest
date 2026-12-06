/** Constants for the PR Brief block (M5). Types come from shared via `import type` only. */
import type { RiskSeverity } from "@devdigest/shared";

/** Text colour class of a risk severity (the severity is also written as text, never by colour alone). */
export const SEVERITY_TEXT_CLASS: Record<RiskSeverity, string> = {
  high: "text-crit",
  medium: "text-warn",
  low: "text-text-secondary",
};

/** Hint kinds shown next to a missing brief input. */
export type MissingHint = "derive" | "resync" | "settings" | "attach";

/** Hint for a missing input, keyed by `<input>:<reason>` (Reference table "Missing inputs"). */
export const MISSING_HINT: Record<string, MissingHint> = {
  "intent:not_derived": "derive",
  "blast:index_failed": "resync",
  "blast:no_data": "resync",
  "linked_issue:github_unavailable": "settings",
  "specs:none_attached": "attach",
};

/** API error codes that have their own message under `brief.card.errors`. */
export const KNOWN_ERROR_CODES = [
  "no_api_key",
  "brief_generating",
  "brief_no_files",
  "brief_model_failed",
  "brief_model_output_invalid",
] as const;
