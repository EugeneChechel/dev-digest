/** evals — thresholds and defaults (domain constants, no I/O). */

/** Largest frozen input diff a case may store: 200 KB. */
export const EVAL_INPUT_MAX_BYTES = 200 * 1024;
/** Most cases one agent may have in a run (and so in a snapshot). */
export const EVAL_MAX_CASES = 50;
/** Most expectations one case may hold. */
export const EVAL_MAX_EXPECTATIONS = 20;
/** Longest case name, in characters after trim. */
export const EVAL_NAME_MAX = 120;
/** Longest case notes text, in characters. */
export const EVAL_NOTES_MAX = 2000;
/** Longest expectation file path, in characters. */
export const EVAL_FILE_MAX = 500;
/** Widest line range one expectation may cover (end_line - start_line); bounds grounding work. */
export const EVAL_MAX_LINE_SPAN = 5000;
/** Longest proposed (draft) case name. */
export const EVAL_DRAFT_NAME_MAX = 60;
/** Name proposed when a finding title has no usable characters. */
export const EVAL_DRAFT_NAME_FALLBACK = 'eval-case';
/** Run summaries returned by `GET /agents/:id/eval-runs`. */
export const EVAL_RUNS_LIST_LIMIT = 50;
/** Workspace-wide recent run summaries on the dashboard. */
export const EVAL_RECENT_RUNS = 20;
/** Wall-clock cap for one case (one review-engine call chain). */
export const EVAL_CASE_TIMEOUT_MS = 300_000;
/** Longest stored error text (characters, cut on code points). */
export const EVAL_ERROR_TEXT_MAX = 500;
/** Longest PR title placed in the task line given to the model. */
export const EVAL_TASK_TITLE_MAX = 200;
/** Message of the single log entry written when a run finishes. */
export const EVAL_RUN_LOG_MESSAGE = 'eval: run finished';
/** Error stored on runs that were queued or running when the server restarted. */
export const EVAL_RUN_INTERRUPTED = 'eval_run_interrupted';
/** Run-creation cap per workspace (see routes). */
export const EVAL_RUN_RATE_MAX = 5;
/** Pause before the single retry of the best-effort mark-failed update. */
export const EVAL_MARK_FAILED_RETRY_MS = 500;

/** head_sha stored on a hand-written (Case Editor) case: it has no PR head. */
export const EVAL_MANUAL_HEAD_SHA = 'manual';
/** Longest PR title a hand-written case may carry. */
export const EVAL_PR_TITLE_MAX = 300;
