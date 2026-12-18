/**
 * Review module constants.
 */

/**
 * Studio review strategy. 'single-pass' = send the WHOLE diff in ONE LLM call.
 * We deliberately do NOT use 'auto'/map-reduce by default: map-reduce makes one
 * call PER FILE, which is slow and fragile (any single file's transient 5xx
 * fails the entire run) and unnecessary — the whole diff already fits the
 * model's context.
 */
export const REVIEW_STRATEGY = 'single-pass' as const;

/** Max agent reviews of one request that run at the same time. */
export const MAX_PARALLEL_REVIEWS = 10;

/** Max characters of the strongest finding's rationale kept as a take's note. */
export const CONFLICT_NOTE_MAX_CHARS = 200;

/** How many newest multi-agent runs of a PR the history route returns. */
export const MULTI_AGENT_HISTORY_LIMIT = 5;

/** How many newest multi-agent runs of a repo the Configure run page lists. */
export const REPO_MULTI_AGENT_HISTORY_LIMIT = 10;

/** How many newest `done` runs of an agent feed its duration / cost estimate. */
export const ESTIMATE_SAMPLE_SIZE = 10;
