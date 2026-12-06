import type { OnboardingReason } from "@devdigest/shared";

/** Section ids in page order; also the keys under `sections.*` in messages and the Onboarding keys. */
export const SECTION_IDS = ["architecture", "critical", "run", "reading", "tasks"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** DOM id prefix of a section element (target of the "On this page" links). */
export const SECTION_DOM_PREFIX = "tour-";

/** Reasons in the order of the spec's Reference table; decides which recovery action is shown. */
export const REASON_ORDER: readonly OnboardingReason[] = [
  "no_api_key",
  "no_index",
  "index_failed",
  "index_partial",
  "repo_facts_missing",
  "model_failed",
  "model_output_invalid",
  "generation_timeout",
  "index_unreadable",
  "flag_off",
  "index_bounded",
  "unsupported_language",
];

export type RecoveryAction = "addKey" | "resync" | "retry";

/** Recovery action per reason; reasons without an entry have none. */
export const REASON_RECOVERY: Partial<Record<OnboardingReason, RecoveryAction>> = {
  no_api_key: "addKey",
  no_index: "resync",
  index_failed: "resync",
  index_partial: "resync",
  repo_facts_missing: "resync",
  model_failed: "retry",
  model_output_invalid: "retry",
  generation_timeout: "retry",
  index_unreadable: "retry",
};

/** How long a copy button shows "Copied" / "Couldn’t copy" before it resets. */
export const COPIED_FEEDBACK_MS = 2000;

/** Longest file path shown before it is shortened in the middle. */
export const PATH_MAX_CHARS = 56;

/** Settings route that holds the API keys. */
export const API_KEYS_HREF = "/settings/api-keys";
