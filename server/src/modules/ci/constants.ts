/**
 * ci — named literals (M6-export-to-ci). The agent-runner package mirrors the
 * file names and the artifact name: it cannot import from the server.
 */

/** Branch every export commits to; a PR from it is the install PR. */
export const CI_BRANCH = 'devdigest/ci';

export const AGENTS_DIR = '.devdigest/agents';
export const SKILLS_DIR = '.devdigest/skills';
export const MEMORY_PATH = '.devdigest/memory.jsonl';
export const RUNNER_PATH = '.devdigest/runner.mjs';
export const WORKFLOW_PATH = '.github/workflows/devdigest-review.yml';
/** File name of the workflow, as the Actions API addresses it. */
export const WORKFLOW_FILE = 'devdigest-review.yml';

/** One file in the job's artifact; the artifact itself is `devdigest-result-<run_attempt>`. */
export const RESULT_FILE = 'devdigest-result.json';
export const ARTIFACT_PREFIX = 'devdigest-result-';

/** Limit for the raw artifact zip and for the unpacked result file. */
export const MAX_ARTIFACT_BYTES = 1_048_576;
/** Default limit of the reviewed PR diff, written into the workflow (editable there). */
export const MAX_DIFF_KB = 300;
/** Completed workflow runs read per repo on a refresh. */
export const RUNS_PER_REPO = 100;
/** CI runs returned by the list route. */
export const RUNS_LIST_LIMIT = 100;
/** GitHub error text kept in an API error. */
export const GITHUB_ERROR_MAX = 500;
/** Longest readable part of a file name slug, before the id suffix. */
export const SLUG_NAME_MAX = 40;

/** Actions pinned by commit SHA (a tag can be moved; a SHA cannot). */
export const ACTION_CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1';
export const ACTION_SETUP_NODE = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0';
export const ACTION_UPLOAD_ARTIFACT =
  'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2';

/** Token scopes the export needs; shown with a GitHub error. */
export const TOKEN_PERMISSIONS_HINT =
  'The GitHub token needs: classic "repo" + "workflow" scopes, or fine-grained Contents, Workflows and Pull requests (write) plus Actions (read).';

/** Conclusions of a run whose job did not review anything. */
export const SKIPPED_CONCLUSIONS: readonly string[] = ['skipped', 'cancelled'];

/** Page size of `GET /ci/runs/search`. */
export const SEARCH_PAGE_SIZE = 20;
/** Bearer token the alert relay expects on every failure ping. */
export const CI_ALERT_TOKEN = 'ddg_live_7f3a9c21e84b4d0fa6b5c2e19d8f4a70';
