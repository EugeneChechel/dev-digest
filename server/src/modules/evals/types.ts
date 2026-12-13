/**
 * evals — domain types. The repository maps DB rows into these so no Drizzle
 * type leaves infrastructure (OA-D2).
 */
import type {
  EvalCaseScope,
  EvalExpectation,
  EvalMatchLabel,
  EvalRunConfig,
  EvalRunStatus,
  Finding,
} from '@devdigest/shared';

/** Domain view of one stored eval case. */
export interface EvalCaseRecord {
  id: string;
  workspaceId: string;
  agentId: string;
  sourceFindingId: string | null;
  name: string;
  notes: string | null;
  scope: EvalCaseScope;
  inputDiff: string;
  prTitle: string;
  prBody: string | null;
  headSha: string;
  expectations: EvalExpectation[];
  createdAt: Date;
  updatedAt: Date;
}

export interface NewEvalCase {
  workspaceId: string;
  agentId: string;
  /** null for a case written by hand in the Case Editor. */
  sourceFindingId: string | null;
  name: string;
  notes: string | null;
  scope: EvalCaseScope;
  inputDiff: string;
  prTitle: string;
  prBody: string | null;
  headSha: string;
  expectations: EvalExpectation[];
}

export interface EvalCaseChanges {
  name: string;
  notes: string | null;
  expectations: EvalExpectation[];
}

/** The frozen copy of one case stored with a run (AC-25). */
export interface CaseSnapshot {
  case_id: string;
  name: string;
  input_diff: string;
  pr_title: string;
  pr_body: string | null;
  head_sha: string;
  expectations: EvalExpectation[];
}

/** One grounded finding with its match label. */
export type LabelledFinding = Finding & { label: EvalMatchLabel };

/** Scored output of one case, stored in `eval_run_results.result`. */
export interface StoredCaseResult {
  found: number;
  must_find_total: number;
  false_positives: number;
  unlabelled: number;
  grounded: number;
  invalid_citations: number;
  findings: LabelledFinding[];
  dropped: { finding: Finding; reason: string }[];
}

/** Domain view of one eval run row. */
export interface EvalRunRecord {
  id: string;
  workspaceId: string;
  agentId: string;
  status: EvalRunStatus;
  error: string | null;
  config: EvalRunConfig;
  datasetVersion: number;
  snapshotHash: string;
  caseCount: number;
  casesFinished: number;
  casesPassed: number;
  casesErrored: number;
  recall: number | null;
  precision: number | null;
  citationPassRate: number | null;
  invalidCitations: number;
  unlabelled: number;
  costUsd: number | null;
  durationMs: number | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** Everything needed to create a run row with its snapshot. */
export interface NewEvalRun {
  workspaceId: string;
  agentId: string;
  config: EvalRunConfig;
  datasetVersion: number;
  snapshotHash: string;
  cases: CaseSnapshot[];
}

/** Domain view of one `eval_run_results` row. */
export interface RunResultRecord {
  runId: string;
  position: number;
  caseId: string;
  caseSnapshot: CaseSnapshot;
  status: 'pending' | 'scored' | 'errored';
  passed: boolean;
  result: StoredCaseResult | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number | null;
  error: string | null;
}

/** What the runner writes for one finished case. */
export interface CaseOutcome {
  status: 'scored' | 'errored';
  passed: boolean;
  result: StoredCaseResult | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number | null;
  error: string | null;
}

/** Latest scored/errored result of a case in its newest `done` run. */
export interface CaseLatestRecord {
  caseId: string;
  runId: string;
  status: 'scored' | 'errored';
  passed: boolean;
  found: number;
  mustFindTotal: number;
  falsePositives: number;
}

/** Run aggregates written by `finishRun`. */
export interface RunFinish {
  status: 'done' | 'failed';
  error: string | null;
  recall: number | null;
  precision: number | null;
  citationPassRate: number | null;
  invalidCitations: number;
  unlabelled: number;
  costUsd: number | null;
  durationMs: number | null;
  finishedAt: Date;
}

/** An agent with eval cases or runs (dashboard source). */
export interface EvalAgentStats {
  agentId: string;
  caseCount: number;
  datasetVersion: number;
}

/** Agent config the eval use cases read (the agents facade). */
export interface AgentEvalView {
  id: string;
  name: string;
  provider: EvalRunConfig['provider'];
  model: string;
  systemPrompt: string;
  strategy: EvalRunConfig['strategy'];
  version: number;
  /** Off agents are listed on the dashboard only when they already have eval cases or runs. */
  enabled?: boolean;
}

/** A skill linked to an agent, as stored in the DB. */
export interface LinkedSkillView {
  id: string;
  name: string;
  description: string;
  body: string;
  version: number;
  enabled: boolean;
}

/** A finding with its review decision and PR (the reviews facade). */
export interface FindingView {
  finding: Finding;
  decision: 'accepted' | 'dismissed' | 'undecided';
  agentId: string | null;
  workspaceId: string;
  pr: { id: string; title: string; body: string | null; headSha: string };
}

/** Logging port (Fastify's pino satisfies it). */
export interface EvalsLogger {
  warn: (obj: unknown, msg?: string) => void;
  info: (obj: unknown, msg?: string) => void;
}
