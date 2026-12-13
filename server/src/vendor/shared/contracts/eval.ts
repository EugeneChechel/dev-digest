import { z } from 'zod';
import { Finding } from './findings.js';

/**
 * M6 Eval Pipeline contracts (SPEC-21 / SPEC-22): eval cases built from findings,
 * frozen-snapshot runs, mechanical scoring, compare and dashboard.
 *
 * This file is byte-identical in `server/src/vendor/shared` and
 * `client/src/vendor/shared` (a parity test compares them). It imports only
 * `zod` and `./findings.js`.
 */

// Local, non-exported enums (kept out of the barrel on purpose).
const EvalProvider = z.enum(['openai', 'anthropic', 'openrouter']);
const EvalStrategy = z.enum(['auto', 'single-pass', 'map-reduce']);

// ---- Expectations & cases ----

export const EvalExpectationKind = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationKind = z.infer<typeof EvalExpectationKind>;

export const EvalExpectation = z.object({
  kind: EvalExpectationKind,
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  severity: z.string().nullish(),
  category: z.string().nullish(),
  title: z.string().nullish(),
});
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalCaseScope = z.enum(['file', 'pr']);
export type EvalCaseScope = z.infer<typeof EvalCaseScope>;

export const EvalDraftQuery = z.object({
  scope: EvalCaseScope.optional(),
});
export type EvalDraftQuery = z.infer<typeof EvalDraftQuery>;

export const EvalCaseDraft = z.object({
  source_finding_id: z.string(),
  name: z.string(),
  agent: z.object({ id: z.string(), name: z.string() }).nullable(),
  expectation: EvalExpectation,
  scope: EvalCaseScope,
  input_diff: z.string(),
  input_bytes: z.number().int(),
  /** sha256 (hex) of the input diff the draft is built from; echoed back on create. */
  input_sha256: z.string(),
  too_large: z.boolean(),
  pr_title: z.string(),
  pr_body: z.string().nullable(),
  head_sha: z.string(),
  location_in_diff: z.boolean(),
  existing_case_id: z.string().nullable(),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

/** Create payload (agent is taken from the path). Structural types only; the "Case validation" rules live in the server domain. */
export const EvalCaseInput = z.object({
  source_finding_id: z.string().uuid(),
  scope: EvalCaseScope,
  head_sha: z.string(),
  /** From the draft; create answers 409 `eval_case_head_changed` when the rebuilt input differs. */
  input_sha256: z.string(),
  name: z.string(),
  notes: z.string().nullish(),
  expectations: z.array(EvalExpectation),
  confirm_must_not_flag: z.boolean().optional(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** Case Editor payload: a case written by hand from a pasted unified diff (no source finding). */
export const EvalCaseManualInput = z.object({
  name: z.string(),
  notes: z.string().nullish(),
  input_diff: z.string(),
  pr_title: z.string(),
  pr_body: z.string().nullish(),
  expectations: z.array(EvalExpectation),
  confirm_must_not_flag: z.boolean().optional(),
});
export type EvalCaseManualInput = z.infer<typeof EvalCaseManualInput>;

export const EvalCaseUpdate = z.object({
  name: z.string(),
  notes: z.string().nullish(),
  expectations: z.array(EvalExpectation),
  confirm_must_not_flag: z.boolean().optional(),
});
export type EvalCaseUpdate = z.infer<typeof EvalCaseUpdate>;

export const EvalCaseStatus = z.enum(['pass', 'fail', 'errored', 'never_run']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

export const EvalCaseLatest = z.object({
  run_id: z.string(),
  status: z.enum(['scored', 'errored']),
  found: z.number().int(),
  must_find_total: z.number().int(),
  false_positives: z.number().int(),
});
export type EvalCaseLatest = z.infer<typeof EvalCaseLatest>;

export const EvalCase = z.object({
  id: z.string(),
  agent_id: z.string(),
  source_finding_id: z.string().nullable(),
  name: z.string(),
  notes: z.string().nullable(),
  scope: EvalCaseScope,
  expectations: z.array(EvalExpectation),
  input_diff: z.string(),
  input_bytes: z.number().int(),
  pr_title: z.string(),
  pr_body: z.string().nullable(),
  head_sha: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  status: EvalCaseStatus,
  latest: EvalCaseLatest.nullable(),
});
export type EvalCase = z.infer<typeof EvalCase>;

export const EvalCasesResponse = z.object({
  dataset_version: z.number().int(),
  cases: z.array(EvalCase),
});
export type EvalCasesResponse = z.infer<typeof EvalCasesResponse>;

// ---- Runs ----

export const EvalRunStatus = z.enum(['queued', 'running', 'done', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalSkillSnapshot = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int(),
  description: z.string(),
  body: z.string(),
});
export type EvalSkillSnapshot = z.infer<typeof EvalSkillSnapshot>;

export const EvalRunConfig = z.object({
  agent_version: z.number().int(),
  provider: EvalProvider,
  model: z.string(),
  system_prompt: z.string(),
  strategy: EvalStrategy,
  skills: z.array(EvalSkillSnapshot),
});
export type EvalRunConfig = z.infer<typeof EvalRunConfig>;

export const EvalRunSummary = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: EvalRunStatus,
  error: z.string().nullable(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
  agent_version: z.number().int(),
  provider: EvalProvider,
  model: z.string(),
  dataset_version: z.number().int(),
  snapshot_hash: z.string(),
  case_count: z.number().int(),
  cases_finished: z.number().int(),
  cases_passed: z.number().int(),
  cases_errored: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_pass_rate: z.number().nullable(),
  invalid_citations: z.number().int(),
  unlabelled: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

export const EvalMatchLabel = z.enum(['tp', 'fp', 'unlabelled']);
export type EvalMatchLabel = z.infer<typeof EvalMatchLabel>;

export const EvalCaseResult = z.object({
  case_id: z.string(),
  name: z.string(),
  position: z.number().int(),
  status: z.enum(['pending', 'scored', 'errored']),
  passed: z.boolean(),
  found: z.number().int(),
  must_find_total: z.number().int(),
  false_positives: z.number().int(),
  unlabelled: z.number().int(),
  grounded: z.number().int(),
  invalid_citations: z.number().int(),
  expectations: z.array(EvalExpectation),
  findings: z.array(Finding.extend({ label: EvalMatchLabel })),
  dropped: z.array(z.object({ finding: Finding, reason: z.string() })),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  error: z.string().nullable(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

export const EvalRunDetail = z.object({
  summary: EvalRunSummary,
  config: EvalRunConfig,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

// ---- Compare ----

export const EvalCompareQuery = z.object({
  base: z.string().uuid(),
  head: z.string().uuid(),
});
export type EvalCompareQuery = z.infer<typeof EvalCompareQuery>;

export const EvalCompareLabel = z.enum([
  'fixed',
  'regressed',
  'unchanged_pass',
  'unchanged_fail',
  'only_base',
  'only_head',
]);
export type EvalCompareLabel = z.infer<typeof EvalCompareLabel>;

export const EvalCompare = z.object({
  base: EvalRunSummary,
  head: EvalRunSummary,
  base_config: EvalRunConfig,
  head_config: EvalRunConfig,
  same_dataset: z.boolean(),
  deltas: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    citation_pass_rate: z.number().nullable(),
    invalid_citations: z.number(),
    cases_passed: z.number(),
    cost_usd: z.number().nullable(),
  }),
  cases: z.array(
    z.object({
      case_id: z.string(),
      name: z.string(),
      label: EvalCompareLabel,
    }),
  ),
});
export type EvalCompare = z.infer<typeof EvalCompare>;

// ---- Dashboard ----

export const EvalDashboardRow = z.object({
  agent_id: z.string(),
  name: z.string(),
  provider: EvalProvider,
  model: z.string(),
  case_count: z.number().int(),
  dataset_version: z.number().int(),
  latest_run: EvalRunSummary.nullable(),
  latest_done_run: EvalRunSummary.nullable(),
  stale: z.boolean(),
});
export type EvalDashboardRow = z.infer<typeof EvalDashboardRow>;

export const EvalDashboard = z.object({
  agents: z.array(EvalDashboardRow),
  recent_runs: z.array(EvalRunSummary).max(20),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;
