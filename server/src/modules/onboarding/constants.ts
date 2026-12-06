/**
 * onboarding — named literals (thresholds, job kinds, limits). UPPER_SNAKE + JSDoc.
 */

/**
 * Tour generator version. Increase it whenever the section rules, the Reference
 * tables or the shape of the output change: stored tours with another version
 * are reported stale (`generator_changed`).
 */
export const ONBOARDING_GENERATOR_VERSION = 2; // 2: how-to-run uses the recorded `envFile`. Facts recorded before `envFile` existed live only in local dev DBs (unmerged feature); Refresh (`onlyIfMissing`) only rebuilds `repo_facts`, a stored tour is not stale and keeps its old text until a manual Regenerate

/** JobRunner kind of the background generation. */
export const ONBOARDING_JOB_KIND = 'onboarding-generate';

/** A generation still running this long after its claim is failed (`generation_timeout`). */
export const GENERATION_TIMEOUT_MS = 120_000;
/** Upper bound of the one model request. */
export const MODEL_TIMEOUT_MS = 60_000;
/** Below this remaining window the model call is not started (the generation is discarded). */
export const MIN_MODEL_WINDOW_MS = 5_000;
/** Time kept in reserve after the model call for persisting the result. */
export const FINISH_RESERVE_MS = 2_000;

/**
 * JobRunner handler timeout for the onboarding job. It must outlast the in-handler 120 s
 * deadline plus the finish reserve. The runner's timeout only rejects the handler's promise
 * (`jobs` row marked failed); it does not cancel the handler, and a `TimeoutError` is not retried.
 * A generation that runs to its limit would therefore get a failed `jobs` row although the tour
 * was stored, and its handler would keep running. The slack covers the last DB round trips.
 */
export const JOB_HANDLER_TIMEOUT_MS = GENERATION_TIMEOUT_MS + FINISH_RESERVE_MS + 10_000;

/** Output budget of the model call. */
export const MAX_OUTPUT_TOKENS = 2_500;
/** Input budget for all facts sent to the model. */
export const FACTS_TOKEN_BUDGET = 6_000;

/** Prompt budget caps (Reference table "Prompt budget"). */
export const MAX_RANKED_FILES = 40;
export const MAX_ENDPOINT_FACTS = 50;
export const MAX_SCRIPT_FACTS = 20;
export const MAX_DIR_FACTS = 20;
export const REPO_MAP_TOKEN_CAP = 1_500;
export const README_BYTE_CAP = 4_096;

export const READING_PATH_SIZE = 10;
export const CRITICAL_PATHS_MAX = 6;
export const FIRST_TASKS_MAX = 3;
export const DIAGRAM_NODES_MAX = 20;
export const ENTRY_POINTS_MAX = 20;

/** Model text limits (any breach makes the output invalid). */
export const TEXT_LIMITS = {
  narrative: 2_000,
  line: 200,
  taskTitle: 100,
  taskDescription: 400,
} as const;

/** Directory names that exclude every file below them from the reading path. */
export const EXCLUDED_DIR_NAMES: readonly string[] = [
  'test',
  'tests',
  '__tests__',
  '__mocks__',
  'mocks',
  'fixtures',
  '__fixtures__',
  'migrations',
];

/** File name patterns excluded from the reading path (tests, types, configs). */
export const EXCLUDED_FILE_PATTERNS: readonly RegExp[] = [
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /\.d\.[cm]?ts$/,
  /(^|\/)(vitest|jest|vite|webpack|rollup|tsup|babel|eslint|prettier|postcss|tailwind|next|playwright|drizzle)\.config\.[^/]+$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /(^|\/)\.(eslintrc|prettierrc|babelrc)[^/]*$/,
];
