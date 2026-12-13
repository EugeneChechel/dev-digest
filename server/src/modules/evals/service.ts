import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseManualInput,
  EvalCaseScope,
  EvalCaseUpdate,
  EvalCasesResponse,
  EvalCompare,
  EvalCompareQuery,
  EvalDashboard,
  EvalExpectation,
  EvalRunConfig,
  EvalRunDetail,
  EvalRunSummary,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import {
  EVAL_INPUT_MAX_BYTES,
  EVAL_MANUAL_HEAD_SHA,
  EVAL_MAX_CASES,
  EVAL_PR_TITLE_MAX,
  EVAL_RECENT_RUNS,
  EVAL_RUNS_LIST_LIMIT,
  EVAL_RUN_INTERRUPTED,
} from './constants.js';
import { labelCases, metricDeltas, sameDataset } from './domain/compare.js';
import { toCaseResult, toEvalCaseDto, toRunSummary } from './domain/dto.js';
import {
  decodeFindingPath,
  draftName,
  inputBytes,
  locationInDiff,
  manualInputDiff,
  proposeExpectation,
  scopedInput,
  inputSha256,
} from './domain/draft.js';
import { snapshotHash } from './domain/snapshot.js';
import { isStale } from './domain/stale.js';
import { findOverlap, validateCase } from './domain/validation.js';
import type { AgentEvalSource, EvalStore, FindingSource, PrDiffSource } from './ports.js';
import type { CaseSnapshot, EvalCaseRecord, EvalsLogger, FindingView } from './types.js';

/** Collaborators, injected by the composition root (OA-A2). */
export interface EvalsServiceDeps {
  store: EvalStore;
  uow: UnitOfWork;
  findings: FindingSource;
  prDiff: PrDiffSource;
  agents: AgentEvalSource;
  /** True when a key for the provider is available. */
  providerReady: (provider: EvalRunConfig['provider']) => Promise<boolean>;
  /** Starts the background run; must not throw and must not be awaited by the request. */
  schedule: (job: { workspaceId: string; runId: string }) => void;
  now: () => Date;
  log: EvalsLogger;
}

type Decided = FindingView & { decision: 'accepted' | 'dismissed' };

/**
 * evals — application service. One public method per use case (OA-A1): load
 * through ports, call domain functions, persist (several writes inside one
 * `uow.run`, OA-A3), return contract DTOs, throw AppError subclasses. The
 * eval runner (runner.ts) executes the queued runs; this class never calls a model.
 */
export class EvalsService {
  constructor(private readonly deps: EvalsServiceDeps) {}

  // ---- drafts and cases -----------------------------------------------------

  /** Draft of a case from a decided finding; stores nothing (AC-1…AC-9). */
  async draft(workspaceId: string, findingId: string, scope: EvalCaseScope = 'file'): Promise<EvalCaseDraft> {
    const view = await this.decidedFinding(workspaceId, findingId);
    const raw = await this.deps.prDiff.rawDiff(workspaceId, view.pr.id);
    const input = scopedInput(raw, scope, view.finding.file);
    const bytes = inputBytes(input);
    const tooLarge = bytes > EVAL_INPUT_MAX_BYTES;
    const expectation = proposeExpectation(view.finding, view.decision);
    const agent = view.agentId ? await this.deps.agents.getAgent(workspaceId, view.agentId) : undefined;
    return {
      source_finding_id: findingId,
      name: draftName(view.finding.title),
      agent: agent ? { id: agent.id, name: agent.name } : null,
      expectation,
      scope,
      input_diff: tooLarge ? '' : input,
      input_bytes: bytes,
      input_sha256: inputSha256(input),
      too_large: tooLarge,
      pr_title: view.pr.title,
      pr_body: view.pr.body,
      head_sha: view.pr.headSha,
      location_in_diff: locationInDiff(input, expectation),
      existing_case_id: await this.deps.store.caseIdByFinding(workspaceId, findingId),
    };
  }

  async createCase(workspaceId: string, agentId: string, input: EvalCaseInput): Promise<EvalCase> {
    const { store, uow } = this.deps;
    if (!(await this.deps.agents.getAgent(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const view = await this.decidedFinding(workspaceId, input.source_finding_id);
    if (view.pr.headSha !== input.head_sha) {
      throw new AppError('eval_case_head_changed', 'The pull request head moved since the draft.', 409);
    }
    const raw = await this.deps.prDiff.rawDiff(workspaceId, view.pr.id);
    const inputDiff = scopedInput(raw, input.scope, view.finding.file);
    if (inputBytes(inputDiff) > EVAL_INPUT_MAX_BYTES) {
      throw new AppError('eval_case_too_large', 'The input diff is larger than 200 KB.', 422);
    }
    // The stored input must be the one the user saw in the draft (the diff source can differ between calls).
    if (inputSha256(inputDiff) !== input.input_sha256) {
      throw new AppError('eval_case_head_changed', 'The pull request diff changed since the draft.', 409);
    }
    this.assertCaseRules(input, inputDiff);

    const now = this.deps.now();
    const outcome = await uow.run(async (tx) => {
      await store.lockSet(workspaceId, agentId, tx);
      const inserted = await store.insertCase(
        {
          workspaceId,
          agentId,
          sourceFindingId: input.source_finding_id,
          name: input.name.trim(),
          notes: input.notes ?? null,
          scope: input.scope,
          inputDiff,
          prTitle: view.pr.title,
          prBody: view.pr.body,
          headSha: view.pr.headSha,
          expectations: input.expectations,
        },
        now,
        tx,
      );
      if ('record' in inserted) await store.bumpVersion(agentId, now, tx);
      return inserted;
    });
    if (!('record' in outcome)) {
      throw new AppError('eval_case_exists', 'An eval case already exists for this finding.', 409, {
        id: outcome.conflictId,
      });
    }
    return toEvalCaseDto(outcome.record, undefined);
  }

  /**
   * Case Editor: a case written by hand from a pasted unified diff, for incidents the agent never
   * flagged (no source finding). The pasted diff is frozen like a draft's input; same case rules.
   */
  async createManualCase(workspaceId: string, agentId: string, input: EvalCaseManualInput): Promise<EvalCase> {
    const { store, uow } = this.deps;
    if (!(await this.deps.agents.getAgent(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const prTitle = input.pr_title.trim();
    if (prTitle.length < 1 || prTitle.length > EVAL_PR_TITLE_MAX) {
      throw new AppError('eval_case_invalid', `pr_title must be 1-${EVAL_PR_TITLE_MAX} characters`, 422, {
        field: 'pr_title',
      });
    }
    const inputDiff = manualInputDiff(input.input_diff);
    if (!inputDiff) {
      throw new AppError('eval_case_invalid', 'input_diff must be a unified diff with at least one hunk', 422, {
        field: 'input_diff',
      });
    }
    if (inputBytes(inputDiff) > EVAL_INPUT_MAX_BYTES) {
      throw new AppError('eval_case_too_large', 'The input diff is larger than 200 KB.', 422);
    }
    this.assertCaseRules(input, inputDiff);

    const now = this.deps.now();
    const outcome = await uow.run(async (tx) => {
      await store.lockSet(workspaceId, agentId, tx);
      const inserted = await store.insertCase(
        {
          workspaceId,
          agentId,
          sourceFindingId: null,
          name: input.name.trim(),
          notes: input.notes ?? null,
          scope: 'pr',
          inputDiff,
          prTitle,
          prBody: input.pr_body?.trim() || null,
          headSha: EVAL_MANUAL_HEAD_SHA,
          expectations: input.expectations,
        },
        now,
        tx,
      );
      if ('record' in inserted) await store.bumpVersion(agentId, now, tx);
      return inserted;
    });
    if (!('record' in outcome)) throw new AppError('eval_case_exists', 'The eval case could not be saved.', 409);
    return toEvalCaseDto(outcome.record, undefined);
  }

  async getCase(workspaceId: string, id: string): Promise<EvalCase> {
    const rec = await this.requireCase(workspaceId, id);
    return this.withLatest(rec);
  }

  async listCases(workspaceId: string, agentId: string): Promise<EvalCasesResponse> {
    const { store } = this.deps;
    if (!(await this.deps.agents.getAgent(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const cases = await store.listCases(agentId);
    const latest = await store.latestCaseStatuses(cases.map((c) => c.id));
    return {
      dataset_version: await store.datasetVersion(agentId),
      cases: cases.map((c) => toEvalCaseDto(c, latest.get(c.id))),
    };
  }

  async updateCase(workspaceId: string, id: string, upd: EvalCaseUpdate): Promise<EvalCase> {
    const { store, uow } = this.deps;
    const rec = await this.requireCase(workspaceId, id);
    this.assertCaseRules(upd, rec.inputDiff);
    const now = this.deps.now();
    const updated = await uow.run(async (tx) => {
      await store.lockSet(workspaceId, rec.agentId, tx);
      const row = await store.updateCase(
        workspaceId,
        id,
        { name: upd.name.trim(), notes: upd.notes ?? null, expectations: upd.expectations },
        now,
        tx,
      );
      if (row) await store.bumpVersion(rec.agentId, now, tx);
      return row;
    });
    if (!updated) throw new NotFoundError('Eval case not found');
    return this.withLatest(updated);
  }

  async deleteCase(workspaceId: string, id: string): Promise<void> {
    const { store, uow } = this.deps;
    const rec = await this.requireCase(workspaceId, id);
    const now = this.deps.now();
    const deleted = await uow.run(async (tx) => {
      await store.lockSet(workspaceId, rec.agentId, tx);
      const ok = await store.deleteCase(workspaceId, id, tx);
      if (ok) await store.bumpVersion(rec.agentId, now, tx);
      return ok;
    });
    if (!deleted) throw new NotFoundError('Eval case not found');
  }

  /** finding id → eval case id, for the reviews module (AC-23). */
  caseIdsForFindings(workspaceId: string, findingIds: string[]): Promise<Map<string, string>> {
    return this.deps.store.caseIdsByFindings(workspaceId, findingIds);
  }

  // ---- runs -----------------------------------------------------------------

  /** Snapshot cases and config in one transaction, queue the run (AC-24…AC-31). */
  async startRun(workspaceId: string, agentId: string): Promise<EvalRunSummary> {
    const { store, uow, agents } = this.deps;
    const agent = await agents.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    this.assertCaseCount(await store.countCases(agentId));
    const active = await store.activeRun(agentId);
    if (active) throw activeError(active.id);
    if (!(await this.deps.providerReady(agent.provider))) {
      throw new AppError('no_api_key', `No API key for ${agent.provider}`, 400, { provider: agent.provider });
    }

    const now = this.deps.now();
    // Everything the run will ever read is copied here, under the dataset lock (AC-25, AC-27).
    const outcome = await uow.run(async (tx) => {
      const datasetVersion = await store.lockSet(workspaceId, agentId, tx);
      const fresh = await agents.getAgent(workspaceId, agentId, tx);
      if (!fresh) throw new NotFoundError('Agent not found');
      const cases = await store.listCases(agentId, tx);
      this.assertCaseCount(cases.length);
      const linked = await agents.linkedSkills(agentId, tx);
      const config: EvalRunConfig = {
        agent_version: fresh.version,
        provider: fresh.provider,
        model: fresh.model,
        system_prompt: fresh.systemPrompt,
        strategy: fresh.strategy,
        skills: linked
          .filter((s) => s.enabled)
          .map((s) => ({ id: s.id, name: s.name, version: s.version, description: s.description, body: s.body })),
      };
      const snapshots = cases.map(toSnapshot);
      return store.insertRunWithSnapshot(
        {
          workspaceId,
          agentId,
          config,
          datasetVersion,
          snapshotHash: snapshotHash(snapshots),
          cases: snapshots,
        },
        now,
        tx,
      );
    });
    if (!('run' in outcome)) throw activeError(outcome.conflictId);

    this.deps.schedule({ workspaceId, runId: outcome.run.id });
    return toRunSummary(outcome.run, agent.name);
  }

  async getRun(workspaceId: string, id: string): Promise<EvalRunDetail> {
    const { store } = this.deps;
    const run = await store.getRun(workspaceId, id);
    if (!run) throw new NotFoundError('Eval run not found');
    const results = await store.runResults(run.id);
    return {
      summary: toRunSummary(run, await this.agentName(workspaceId, run.agentId)),
      config: run.config,
      results: results.map(toCaseResult),
    };
  }

  async listRuns(workspaceId: string, agentId: string): Promise<EvalRunSummary[]> {
    const agent = await this.deps.agents.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const runs = await this.deps.store.listRuns(workspaceId, agentId, EVAL_RUNS_LIST_LIMIT);
    return runs.map((r) => toRunSummary(r, agent.name));
  }

  async compare(workspaceId: string, q: EvalCompareQuery): Promise<EvalCompare> {
    const { store } = this.deps;
    const [base, head] = await Promise.all([store.getRun(workspaceId, q.base), store.getRun(workspaceId, q.head)]);
    if (!base || !head) throw new NotFoundError('Eval run not found');
    if (base.id === head.id || base.agentId !== head.agentId || base.status !== 'done' || head.status !== 'done') {
      throw new AppError(
        'eval_compare_invalid',
        'Compare two different finished runs of one agent.',
        422,
      );
    }
    const [baseResults, headResults] = await Promise.all([store.runResults(base.id), store.runResults(head.id)]);
    const name = await this.agentName(workspaceId, base.agentId);
    const baseSummary = toRunSummary(base, name);
    const headSummary = toRunSummary(head, name);
    const toInput = (r: (typeof baseResults)[number]) => ({
      case_id: r.caseId,
      name: r.caseSnapshot.name,
      passed: r.status === 'scored' && r.passed,
    });
    return {
      base: baseSummary,
      head: headSummary,
      base_config: base.config,
      head_config: head.config,
      same_dataset: sameDataset(baseSummary, headSummary),
      deltas: metricDeltas(baseSummary, headSummary),
      cases: labelCases(baseResults.map(toInput), headResults.map(toInput)),
    };
  }

  async dashboard(workspaceId: string): Promise<EvalDashboard> {
    const { store, agents } = this.deps;
    const [stats, agentList, latest, latestDone, recent] = await Promise.all([
      store.agentsWithEval(workspaceId),
      agents.listAgents(workspaceId),
      store.latestRunPerAgent(workspaceId),
      store.latestDoneRunPerAgent(workspaceId),
      store.recentRuns(workspaceId, EVAL_RECENT_RUNS),
    ]);
    const byId = new Map(agentList.map((a) => [a.id, a]));
    const statsById = new Map(stats.map((s) => [s.agentId, s]));
    const rows: EvalDashboard['agents'] = [];
    // Every enabled agent gets a row (a "never run" one included); an off agent only once it has evals.
    for (const agent of agentList) {
      const s = statsById.get(agent.id) ?? { agentId: agent.id, caseCount: 0, datasetVersion: 0 };
      if (agent.enabled === false && !statsById.has(agent.id)) continue;
      const lastDone = latestDone.get(s.agentId);
      const linked = await agents.linkedSkills(s.agentId);
      const stale = isStale(
        {
          agentVersion: agent.version,
          datasetVersion: s.datasetVersion,
          skills: linked.filter((k) => k.enabled).map((k) => ({ id: k.id, version: k.version })),
        },
        lastDone
          ? {
              agent_version: lastDone.config.agent_version,
              dataset_version: lastDone.datasetVersion,
              skills: lastDone.config.skills,
            }
          : null,
      );
      const run = latest.get(s.agentId);
      rows.push({
        agent_id: agent.id,
        name: agent.name,
        provider: agent.provider,
        model: agent.model,
        case_count: s.caseCount,
        dataset_version: s.datasetVersion,
        latest_run: run ? toRunSummary(run, agent.name) : null,
        latest_done_run: lastDone ? toRunSummary(lastDone, agent.name) : null,
        stale,
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return {
      agents: rows,
      recent_runs: recent.map((r) => toRunSummary(r, byId.get(r.agentId)?.name ?? '')),
    };
  }

  /** On boot: runs left `queued` / `running` by a dead process fail (AC-38). */
  async reapInterrupted(): Promise<number> {
    const reaped = await this.deps.store.reapInterrupted(EVAL_RUN_INTERRUPTED, this.deps.now());
    if (reaped > 0) this.deps.log.info({ reaped }, 'evals: reaped interrupted runs');
    return reaped;
  }

  // ---- private ----------------------------------------------------------------

  private async decidedFinding(workspaceId: string, findingId: string): Promise<Decided> {
    const view = await this.deps.findings.findingView(findingId);
    if (!view || view.workspaceId !== workspaceId) throw new NotFoundError('Finding not found');
    if (view.decision === 'undecided') {
      throw new AppError('eval_finding_undecided', 'Accept or dismiss the finding first.', 422);
    }
    // The engine's diff parser keeps a non-ASCII path C-quoted (`"b/caf\303\251.ts"`): decode it once here.
    const finding = { ...view.finding, file: decodeFindingPath(view.finding.file) };
    return { ...view, finding } as Decided;
  }

  private async requireCase(workspaceId: string, id: string): Promise<EvalCaseRecord> {
    const rec = await this.deps.store.getCase(workspaceId, id);
    if (!rec) throw new NotFoundError('Eval case not found');
    return rec;
  }

  private async withLatest(rec: EvalCaseRecord): Promise<EvalCase> {
    const latest = await this.deps.store.latestCaseStatuses([rec.id]);
    return toEvalCaseDto(rec, latest.get(rec.id));
  }

  private async agentName(workspaceId: string, agentId: string): Promise<string> {
    return (await this.deps.agents.getAgent(workspaceId, agentId))?.name ?? '';
  }

  /** Confirmation, "Case validation" table and overlap, in that order (AC-13…AC-15). */
  private assertCaseRules(
    fields: { name: string; notes?: string | null; expectations: EvalExpectation[]; confirm_must_not_flag?: boolean },
    inputDiff: string,
  ): void {
    if (fields.expectations.some((e) => e.kind === 'must_not_flag') && fields.confirm_must_not_flag !== true) {
      throw new AppError('eval_confirmation_required', 'Confirm the must_not_flag expectation.', 422);
    }
    const violation = validateCase(fields, inputDiff);
    if (violation) {
      throw new AppError('eval_case_invalid', violation.message, 422, { field: violation.field });
    }
    if (findOverlap(fields.expectations)) {
      throw new AppError(
        'eval_expectations_overlap',
        'A must_find and a must_not_flag expectation cover the same lines.',
        422,
        { field: 'expectations' },
      );
    }
  }

  private assertCaseCount(count: number): void {
    if (count === 0) throw new AppError('eval_no_cases', 'The agent has no eval cases.', 422);
    if (count > EVAL_MAX_CASES) {
      throw new AppError('eval_too_many_cases', `An eval run takes at most ${EVAL_MAX_CASES} cases.`, 422);
    }
  }
}

function toSnapshot(c: EvalCaseRecord): CaseSnapshot {
  return {
    case_id: c.id,
    name: c.name,
    input_diff: c.inputDiff,
    pr_title: c.prTitle,
    pr_body: c.prBody,
    head_sha: c.headSha,
    expectations: c.expectations,
  };
}

function activeError(id: string | null): AppError {
  return new AppError('eval_run_active', 'An eval run is already queued or running for this agent.', 409, { id });
}
