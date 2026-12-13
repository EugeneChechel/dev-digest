import type {
  EvalCase,
  EvalCaseResult,
  EvalRunSummary,
} from '@devdigest/shared';
import { inputBytes } from './draft.js';
import type { CaseLatestRecord, EvalCaseRecord, EvalRunRecord, RunResultRecord } from '../types.js';

/** Record → API contract mapping (pure). */

/** Case with its status from the newest `done` run that contains it (AC-17). */
export function toEvalCaseDto(rec: EvalCaseRecord, latest: CaseLatestRecord | undefined): EvalCase {
  return {
    id: rec.id,
    agent_id: rec.agentId,
    source_finding_id: rec.sourceFindingId,
    name: rec.name,
    notes: rec.notes,
    scope: rec.scope,
    expectations: rec.expectations,
    input_diff: rec.inputDiff,
    input_bytes: inputBytes(rec.inputDiff),
    pr_title: rec.prTitle,
    pr_body: rec.prBody,
    head_sha: rec.headSha,
    created_at: rec.createdAt.toISOString(),
    updated_at: rec.updatedAt.toISOString(),
    status: !latest ? 'never_run' : latest.status === 'errored' ? 'errored' : latest.passed ? 'pass' : 'fail',
    latest: latest
      ? {
          run_id: latest.runId,
          status: latest.status,
          found: latest.found,
          must_find_total: latest.mustFindTotal,
          false_positives: latest.falsePositives,
        }
      : null,
  };
}

export function toRunSummary(run: EvalRunRecord, agentName: string): EvalRunSummary {
  return {
    id: run.id,
    agent_id: run.agentId,
    agent_name: agentName,
    status: run.status,
    error: run.error,
    created_at: run.createdAt.toISOString(),
    finished_at: run.finishedAt?.toISOString() ?? null,
    agent_version: run.config.agent_version,
    provider: run.config.provider,
    model: run.config.model,
    dataset_version: run.datasetVersion,
    snapshot_hash: run.snapshotHash,
    case_count: run.caseCount,
    cases_finished: run.casesFinished,
    cases_passed: run.casesPassed,
    cases_errored: run.casesErrored,
    recall: run.recall,
    precision: run.precision,
    citation_pass_rate: run.citationPassRate,
    invalid_citations: run.invalidCitations,
    unlabelled: run.unlabelled,
    cost_usd: run.costUsd,
    duration_ms: run.durationMs,
  };
}

/** One result per case of the snapshot; a pending or errored case carries zeros (A-4). */
export function toCaseResult(r: RunResultRecord): EvalCaseResult {
  const res = r.result;
  return {
    case_id: r.caseId,
    name: r.caseSnapshot.name,
    position: r.position,
    status: r.status,
    passed: r.passed,
    found: res?.found ?? 0,
    must_find_total: res?.must_find_total ?? 0,
    false_positives: res?.false_positives ?? 0,
    unlabelled: res?.unlabelled ?? 0,
    grounded: res?.grounded ?? 0,
    invalid_citations: res?.invalid_citations ?? 0,
    expectations: r.caseSnapshot.expectations,
    findings: res?.findings ?? [],
    dropped: res?.dropped ?? [],
    tokens_in: r.tokensIn,
    tokens_out: r.tokensOut,
    cost_usd: r.costUsd,
    duration_ms: r.durationMs,
    error: r.error,
  };
}
