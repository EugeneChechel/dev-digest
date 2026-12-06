/**
 * brief — named literals (thresholds, caps, limits). UPPER_SNAKE + JSDoc.
 */

/** Generator version stored in each brief. Bump on a change of the prompt, input rendering, grounding or record shape. */
export const BRIEF_GENERATOR_VERSION = 1;

/** Hard wait for the one model request, ms. */
export const MODEL_TIMEOUT_MS = 60_000;

/** Output tokens requested from the model. */
export const MAX_OUTPUT_TOKENS = 1_500;

/** Whole model input (instructions + guard + all inputs), tokens. */
export const INPUT_TOKEN_BUDGET = 8_000;

/** `title` + `description` cap, tokens. */
export const TITLE_DESC_CAP = 1_200;
/** `linked_issue` cap, tokens. */
export const ISSUE_CAP = 800;
/** `intent` cap, tokens. */
export const INTENT_CAP = 600;
/** `blast` cap, tokens. */
export const BLAST_CAP = 1_200;
/** `files` cap, tokens. */
export const FILES_CAP = 1_800;
/** Most file rows sent. */
export const MAX_FILES = 150;
/** `specs` cap, tokens. */
export const SPECS_CAP = 2_000;
/** Most changed symbols sent from the blast map. */
export const MAX_BLAST_SYMBOLS = 20;
/** Most caller files sent from the blast map. */
export const MAX_BLAST_CALLER_FILES = 30;

/** Model output limits (characters). */
export const SUMMARY_MAX = 600;
export const RISK_TITLE_MAX = 200;
export const RISK_EXPLANATION_MAX = 600;
export const FOCUS_REASON_MAX = 200;
/** Most risks kept from the model output (in the model's order). */
export const MAX_RISKS = 6;
/** Most review focus items kept from the model output (in the model's order). */
export const MAX_FOCUS = 8;

/** Inputs cut when the total is over budget, first to last. `files` is cut by role (see FILE_CUT_RANK). */
export const CUT_ORDER = ['specs', 'linked_issue', 'description', 'blast', 'files'] as const;

/** Files cut order by smart diff role: lower rank is dropped first. */
export const FILE_CUT_RANK: Record<string, number> = { boilerplate: 0, docs: 1, tests: 2 };
/** Rank of every other role (dropped last). */
export const FILE_CUT_RANK_REST = 3;

/** The sentence the model must write when no input states the motivation. */
export const NO_MOTIVATION_PHRASE = 'The PR does not state why';

/** Log message of the single generation log entry. */
export const BRIEF_LOG_MESSAGE = 'brief: generated';
