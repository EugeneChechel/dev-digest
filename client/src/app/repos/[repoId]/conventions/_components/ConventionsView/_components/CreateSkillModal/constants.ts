import type { SkillType } from "@devdigest/shared";

/** Default Name of a skill created from conventions. */
export const DEFAULT_SKILL_NAME = "repo-conventions";
/** Default Type of a skill created from conventions. */
export const DEFAULT_SKILL_TYPE: SkillType = "convention";
/** Rough characters-per-token ratio for the body size estimate. */
export const CHARS_PER_TOKEN = 4;
/** Create-request error codes that have their own message under `modal.errors.*`. */
export const KNOWN_CREATE_ERRORS = ["conventions_invalid_candidates", "validation_error", "not_found"] as const;
