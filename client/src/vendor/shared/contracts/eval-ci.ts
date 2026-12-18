import { z } from 'zod';
import { Verdict, Finding } from './findings.js';
import { Conformance, Provider, CiFailOn } from './knowledge.js';

/**
 * A4 — CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `Conformance` lives in `knowledge.ts` (eval contracts live in `eval.ts`);
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `composed_reviews`, `ci_installations`, `ci_runs`,
 * `conformance_checks`).
 */

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

/** Where a CI bundle is delivered. Only `gha` is implemented (M6-export-to-ci). */
export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTrigger = z.infer<typeof CiTrigger>;

export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

/** One generated file in the CI bundle. `contents` is null when only the size is shown (runner bundle). */
export const CiFile = z.object({
  path: z.string(),
  contents: z.string().nullable(),
  size: z.number().int(),
  editable: z.boolean(),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
  // value parses to null, which `.default([])` does NOT catch) — normalize both
  // to an empty array so manifests without skills validate cleanly.
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/export-ci/preview`. */
export const CiPreviewInput = z.object({
  repo: z.string().min(1), // "owner/name"
  triggers: z.array(CiTrigger).min(1).default(['opened', 'synchronize']),
  post_as: CiPostAs.default('github_review'),
});
export type CiPreviewInput = z.infer<typeof CiPreviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiPreviewInputBody = z.input<typeof CiPreviewInput>;

/** Response of `POST /agents/:id/export-ci/preview`. */
export const CiPreview = z.object({ files: z.array(CiFile) });
export type CiPreview = z.infer<typeof CiPreview>;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = CiPreviewInput.extend({
  target: z.literal('gha').default('gha'),
  /** "open_pr" opens a PR with the files; "files" returns them as a zip. */
  action: z.enum(['open_pr', 'files']),
  /** Edited workflow text (the only editable file), at most 100 KB. */
  workflow: z.string().max(102_400).refine((s) => s.trim().length > 0, 'The workflow is empty.').optional(),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

export const CiRunStatus = z.enum(['succeeded', 'no_findings', 'failed']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/** A persisted CI installation (mirrors `ci_installations`) with its last imported run. */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  workflow_version: z.number().int(),
  installed_at: z.string(),
  last_run_status: CiRunStatus.nullable(),
  last_run_at: z.string().nullable(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `POST /agents/:id/export-ci` with `open_pr`. */
export const CiExport = z.object({
  installation: CiInstallation,
  pr_url: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

/** A CI run, imported from a GitHub Actions result artifact. */
export const CiRun = z.object({
  id: z.string(),
  repo: z.string(),
  pr_number: z.number().int().nullable(),
  agent_id: z.string().nullable(),
  agent: z.string().nullable(),
  status: CiRunStatus,
  error: z.string().nullable(),
  verdict: Verdict.nullable(),
  findings_count: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  ran_at: z.string(),
  github_url: z.string().nullable(),
  /** PR head commit of the workflow run, as GitHub reports it; null when unknown. */
  head_sha: z.string().nullable(),
});
export type CiRun = z.infer<typeof CiRun>;

/** Response of `POST /ci/refresh`. */
export const CiRefreshResult = z.object({
  imported: z.number().int(),
  errors: z.array(z.object({ repo: z.string(), message: z.string() })),
});
export type CiRefreshResult = z.infer<typeof CiRefreshResult>;

/** One agent's entry in the result artifact. */
export const CiAgentResult = z.object({
  agent: z.string().regex(/^[a-z0-9-]{1,100}$/),
  status: CiRunStatus,
  // No NUL: Postgres text cannot hold it, and one bad run must not block an import.
  error: z.string().max(1000).refine((s) => !s.includes('\u0000')).nullable(),
  verdict: Verdict.nullable(),
  findings_count: z.number().int().min(0).max(10_000).nullable(),
  cost_usd: z.number().min(0).max(10_000).nullable(),
  duration_ms: z.number().int().min(0).max(86_400_000).nullable(),
});
export type CiAgentResult = z.infer<typeof CiAgentResult>;

/**
 * The artifact uploaded by the CI runner (`devdigest-result.json`), one per job.
 * The server treats it as untrusted: any workflow in the repo can upload one.
 */
export const CiResultArtifact = z.object({
  pr_number: z.number().int().positive().max(2_147_483_647).nullable(),
  /** GitHub id of the repo the job ran in; the import checks it against the workflow run. */
  repository_id: z.number().int().positive(),
  /** PR head commit the job reviewed; the import checks it against the workflow run. */
  head_sha: z.string().regex(/^[0-9a-f]{40}$/),
  results: z.array(CiAgentResult).min(1).max(50),
});
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
