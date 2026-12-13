import type { EvalExpectation } from "@devdigest/shared";

/** Scope a draft is first loaded with (SPEC-22 AC-4). */
export const DEFAULT_SCOPE = "file" as const;

/** Server error codes that have a message in `eval.errors` (others show the server text). */
export const KNOWN_ERROR_CODES = [
  "eval_case_head_changed",
  "eval_case_exists",
  "eval_case_too_large",
  "eval_case_invalid",
  "eval_expectations_overlap",
  "eval_confirmation_required",
  "eval_finding_undecided",
] as const;

/** Error code that offers "Reload draft" (SPEC-22 AC-13). */
export const HEAD_CHANGED_CODE = "eval_case_head_changed";

/** Starting point of an expectation added in the edit modal. */
export const NEW_EXPECTATION: EvalExpectation = { kind: "must_find", file: "", start_line: 1, end_line: 1 };
