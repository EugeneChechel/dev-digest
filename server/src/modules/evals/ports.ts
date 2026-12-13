import type { TxHandle } from '../../platform/unit-of-work.js';
import type {
  AgentEvalView,
  CaseLatestRecord,
  CaseOutcome,
  EvalAgentStats,
  EvalCaseChanges,
  EvalCaseRecord,
  EvalRunRecord,
  FindingView,
  LinkedSkillView,
  NewEvalCase,
  NewEvalRun,
  RunFinish,
  RunResultRecord,
} from './types.js';

/**
 * Persistence port of the evals use cases (cases, dataset version, runs,
 * results). `EvalsRepository` implements it; hermetic service tests pass an
 * in-memory fake together with `MockUnitOfWork`.
 */
export interface EvalStore {
  /** Creates the agent's dataset row if missing and locks it (`FOR UPDATE`); returns the dataset version. */
  lockSet(workspaceId: string, agentId: string, tx: TxHandle): Promise<number>;
  /** Adds 1 to the dataset version; returns the new version. */
  bumpVersion(agentId: string, now: Date, tx: TxHandle): Promise<number>;
  datasetVersion(agentId: string, tx?: TxHandle): Promise<number>;

  /** `conflictId` = the case already stored for the source finding (a duplicate). */
  insertCase(
    input: NewEvalCase,
    now: Date,
    tx?: TxHandle,
  ): Promise<{ record: EvalCaseRecord } | { conflictId: string | null }>;
  updateCase(
    workspaceId: string,
    id: string,
    changes: EvalCaseChanges,
    now: Date,
    tx?: TxHandle,
  ): Promise<EvalCaseRecord | undefined>;
  deleteCase(workspaceId: string, id: string, tx?: TxHandle): Promise<boolean>;
  getCase(workspaceId: string, id: string, tx?: TxHandle): Promise<EvalCaseRecord | undefined>;
  countCases(agentId: string, tx?: TxHandle): Promise<number>;
  /** Cases of an agent, oldest first. */
  listCases(agentId: string, tx?: TxHandle): Promise<EvalCaseRecord[]>;
  caseIdByFinding(workspaceId: string, findingId: string): Promise<string | null>;
  /** finding id → case id, for the findings that have a case. */
  caseIdsByFindings(workspaceId: string, findingIds: string[]): Promise<Map<string, string>>;
  /** case id → its result in the newest `done` run that contains it. */
  latestCaseStatuses(caseIds: string[]): Promise<Map<string, CaseLatestRecord>>;

  activeRun(agentId: string, tx?: TxHandle): Promise<{ id: string } | undefined>;
  /** Run row plus one pending result per case, written together. `conflictId` = the agent's active run. */
  insertRunWithSnapshot(
    input: NewEvalRun,
    now: Date,
    tx?: TxHandle,
  ): Promise<{ run: EvalRunRecord } | { conflictId: string | null }>;
  /** `queued` → `running`; false when the run is no longer queued. */
  markRunning(runId: string, now: Date): Promise<boolean>;
  saveCaseResult(runId: string, position: number, outcome: CaseOutcome, tx?: TxHandle): Promise<void>;
  incrementFinished(
    runId: string,
    delta: { passed: boolean; errored: boolean },
    tx?: TxHandle,
  ): Promise<void>;
  /** Only while the run is still `queued` or `running`. */
  finishRun(runId: string, fields: RunFinish, tx?: TxHandle): Promise<void>;
  /** Best-effort single statement, outside any transaction; only while `queued` or `running`. */
  markRunFailed(workspaceId: string, runId: string, error: string, now: Date): Promise<void>;
  getRun(workspaceId: string, id: string): Promise<EvalRunRecord | undefined>;
  /** Newest first. */
  listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunRecord[]>;
  runResults(runId: string): Promise<RunResultRecord[]>;
  latestRunPerAgent(workspaceId: string): Promise<Map<string, EvalRunRecord>>;
  latestDoneRunPerAgent(workspaceId: string): Promise<Map<string, EvalRunRecord>>;
  recentRuns(workspaceId: string, limit: number): Promise<EvalRunRecord[]>;
  /** Agents of the workspace that have a case or a run. */
  agentsWithEval(workspaceId: string): Promise<EvalAgentStats[]>;
  /** Sets every `queued` / `running` run to `failed`; returns how many. */
  reapInterrupted(error: string, now: Date): Promise<number>;
}

/** Findings facade (reviews module): a finding with its decision and PR. */
export interface FindingSource {
  /** `undefined` when the finding does not exist. */
  findingView(findingId: string): Promise<FindingView | undefined>;
}

/** Raw PR diff, as a review run loads it (git diff, else stored file patches). */
export interface PrDiffSource {
  rawDiff(workspaceId: string, prId: string): Promise<string>;
}

/** Agents facade: config and linked skills (read only). */
export interface AgentEvalSource {
  getAgent(workspaceId: string, agentId: string, tx?: TxHandle): Promise<AgentEvalView | undefined>;
  /** Linked skills in link order, enabled or not. */
  linkedSkills(agentId: string, tx?: TxHandle): Promise<LinkedSkillView[]>;
  /** Every agent of the workspace. */
  listAgents(workspaceId: string): Promise<AgentEvalView[]>;
}
