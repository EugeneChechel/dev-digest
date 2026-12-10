import type { ConventionDropReason } from "@devdigest/shared";

/** Candidate filters in display order. */
export const FILTERS = ["all", "pending", "accepted", "rejected"] as const;

/** Skeleton cards shown while the candidates load. */
export const SKELETON_COUNT = 3;

/** Dropped-candidate reasons in display order. */
export const DROP_REASONS: readonly ConventionDropReason[] = [
  "path_not_sampled",
  "snippet_not_found",
  "snippet_too_long",
  "invalid",
  "secret_like",
  "duplicate",
  "over_limit",
];

/** Scan error codes (SPEC-19) that have their own message under `errors.*`. */
export const KNOWN_SCAN_ERRORS = [
  "no_api_key",
  "conventions_clone_unavailable",
  "conventions_no_samples",
  "conventions_scan_running",
  "conventions_model_failed",
  "conventions_model_output_invalid",
  "scan_interrupted",
] as const;
