// Covers:
//   - draft: scope file keeps one file, too_large drops the diff, existing case is reported, undecided -> 422
//   - createCase: stores the case and bumps the dataset version once
//   - createCase: duplicate finding -> 409 eval_case_exists with the existing id, version unchanged
//   - createCase: moved head -> 409, must_not_flag without confirmation -> 422, bad lines -> 422 with field, overlap -> 422
//   - updateCase / deleteCase bump the dataset version; unknown case -> 404
//   - startRun: no cases -> 422, over 50 cases -> 422, active run -> 409 with its id, no key -> 400 with provider
//   - startRun: copies the agent config with enabled skills only and schedules exactly one job after the snapshot
//   - runner: reads only the frozen snapshot (agent / case edited after startRun are not seen)
//   - runner: PR body goes to the model outside the system prompt; a failing case is errored and the run continues
//   - runner: all cases errored -> run failed; unavailable provider -> failed; one log entry with counts and ids only
//   - runner: a case still running past the case timeout is errored; 1 ms earlier it is not
//   - compare: same run or unfinished run -> 422; reapInterrupted fails queued / running runs
//   - dashboard: agent is stale after its dataset changes since the last done run
//   - AC-18: updateCase leaves the frozen input diff, PR title and body untouched
//   - AC-40: a running run's summary shows cases_finished; AC-56: dashboard recent_runs = 20 newest with agent_name
//   - CR-1: an expectation over the line-span cap is 422 on expectations[i].end_line (create and update)
//   - CR-4: when finishing fails the runner calls markRunFailed, retries once after the pause, then logs a warning
//   - CR-5: a storage error while reading or starting the run (getRun / markRunning) closes the queued run and execute does not throw
//   - CR-11: a git-quoted non-ASCII path drafts a non-empty file input, location_in_diff true, save passes
//   - CR-15: a finding file in the reviewer-core quoted form "b/caf\303\251.ts" drafts a non-empty file input, location_in_diff true, and saves with the decoded path
//   - CR-10: createCase with an input_sha256 that differs from the rebuilt input -> 409 eval_case_head_changed; match -> created; too_large (422) is checked first
//   - CR-9: a timed-out case's signal is aborted, its next model call is refused before the provider, the next case gets a fresh signal
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvalCaseInput, EvalCaseManualInput } from '@devdigest/shared';
import { MockLLMProvider, MockUnitOfWork } from '../src/adapters/mocks.js';
import { NotFoundError } from '../src/platform/errors.js';
import { inputSha256, scopedInput } from '../src/modules/evals/domain/draft.js';
import { EvalsService } from '../src/modules/evals/service.js';
import { EvalRunner } from '../src/modules/evals/runner.js';
import type { AgentEvalSource, EvalStore, FindingSource, PrDiffSource } from '../src/modules/evals/ports.js';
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
} from '../src/modules/evals/types.js';
import {
  EVAL_CASE_TIMEOUT_MS,
  EVAL_INPUT_MAX_BYTES,
  EVAL_MARK_FAILED_RETRY_MS,
  EVAL_MAX_CASES,
  EVAL_MAX_LINE_SPAN,
  EVAL_RECENT_RUNS,
  EVAL_RUN_INTERRUPTED,
  EVAL_RUN_LOG_MESSAGE,
} from '../src/modules/evals/constants.js';

const WS = 'ws-1';
const AGENT = 'agent-1';
const NOW = new Date('2026-01-15T10:00:00Z');

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,3 @@',
  ' const a = 1;',
  '+const b = 2;',
  ' const c = 3;',
  'diff --git a/src/b.ts b/src/b.ts',
  'index 333..444 100644',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1,1 +1,2 @@',
  ' x',
  '+y',
  '',
].join('\n');

/** In-memory EvalStore (OA-T1: paired with MockUnitOfWork, never with the real repository). */
class FakeStore implements EvalStore {
  versions = new Map<string, number>();
  cases = new Map<string, EvalCaseRecord>();
  runs = new Map<string, EvalRunRecord>();
  results = new Map<string, RunResultRecord[]>();
  private seq = 0;

  async lockSet(_ws: string, agentId: string) {
    if (!this.versions.has(agentId)) this.versions.set(agentId, 1);
    return this.versions.get(agentId)!;
  }
  async bumpVersion(agentId: string) {
    const v = (this.versions.get(agentId) ?? 1) + 1;
    this.versions.set(agentId, v);
    return v;
  }
  async datasetVersion(agentId: string) {
    return this.versions.get(agentId) ?? 1;
  }
  async insertCase(input: NewEvalCase, now: Date) {
    const dup = [...this.cases.values()].find((c) => c.sourceFindingId === input.sourceFindingId);
    if (dup) return { conflictId: dup.id };
    const record: EvalCaseRecord = { ...input, id: `case-${++this.seq}`, createdAt: now, updatedAt: now };
    this.cases.set(record.id, record);
    return { record };
  }
  async updateCase(ws: string, id: string, changes: EvalCaseChanges, now: Date) {
    const c = this.cases.get(id);
    if (!c || c.workspaceId !== ws) return undefined;
    const next = { ...c, ...changes, updatedAt: now };
    this.cases.set(id, next);
    return next;
  }
  async deleteCase(ws: string, id: string) {
    const c = this.cases.get(id);
    if (!c || c.workspaceId !== ws) return false;
    return this.cases.delete(id);
  }
  async getCase(ws: string, id: string) {
    const c = this.cases.get(id);
    return c && c.workspaceId === ws ? c : undefined;
  }
  async countCases(agentId: string) {
    return [...this.cases.values()].filter((c) => c.agentId === agentId).length;
  }
  async listCases(agentId: string) {
    return [...this.cases.values()].filter((c) => c.agentId === agentId);
  }
  async caseIdByFinding(_ws: string, findingId: string) {
    return [...this.cases.values()].find((c) => c.sourceFindingId === findingId)?.id ?? null;
  }
  async caseIdsByFindings(_ws: string, ids: string[]) {
    const out = new Map<string, string>();
    for (const c of this.cases.values()) if (c.sourceFindingId && ids.includes(c.sourceFindingId)) out.set(c.sourceFindingId, c.id);
    return out;
  }
  async latestCaseStatuses(caseIds: string[]) {
    const out = new Map<string, CaseLatestRecord>();
    for (const run of [...this.runs.values()].filter((r) => r.status === 'done')) {
      for (const r of this.results.get(run.id) ?? []) {
        if (!caseIds.includes(r.caseId) || r.status === 'pending' || !r.result) continue;
        out.set(r.caseId, {
          caseId: r.caseId,
          runId: run.id,
          status: r.status,
          passed: r.passed,
          found: r.result.found,
          mustFindTotal: r.result.must_find_total,
          falsePositives: r.result.false_positives,
        });
      }
    }
    return out;
  }
  async activeRun(agentId: string) {
    return [...this.runs.values()].find((r) => r.agentId === agentId && (r.status === 'queued' || r.status === 'running'));
  }
  async insertRunWithSnapshot(input: NewEvalRun, now: Date) {
    const active = await this.activeRun(input.agentId);
    if (active) return { conflictId: active.id };
    const run: EvalRunRecord = {
      id: `run-${++this.seq}`,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      status: 'queued',
      error: null,
      config: input.config,
      datasetVersion: input.datasetVersion,
      snapshotHash: input.snapshotHash,
      caseCount: input.cases.length,
      casesFinished: 0,
      casesPassed: 0,
      casesErrored: 0,
      recall: null,
      precision: null,
      citationPassRate: null,
      invalidCitations: 0,
      unlabelled: 0,
      costUsd: null,
      durationMs: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
    };
    this.runs.set(run.id, run);
    this.results.set(
      run.id,
      input.cases.map((c, position) => ({
        runId: run.id,
        position,
        caseId: c.case_id,
        caseSnapshot: c,
        status: 'pending' as const,
        passed: false,
        result: null,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: null,
        durationMs: null,
        error: null,
      })),
    );
    return { run };
  }
  async markRunning(runId: string, now: Date) {
    const r = this.runs.get(runId);
    if (!r || r.status !== 'queued') return false;
    this.runs.set(runId, { ...r, status: 'running', startedAt: now });
    return true;
  }
  async saveCaseResult(runId: string, position: number, o: CaseOutcome) {
    const rows = this.results.get(runId)!;
    rows[position] = { ...rows[position]!, ...o, status: o.status };
  }
  async incrementFinished(runId: string, d: { passed: boolean; errored: boolean }) {
    const r = this.runs.get(runId)!;
    this.runs.set(runId, {
      ...r,
      casesFinished: r.casesFinished + 1,
      casesPassed: r.casesPassed + (d.passed ? 1 : 0),
      casesErrored: r.casesErrored + (d.errored ? 1 : 0),
    });
  }
  async finishRun(runId: string, f: RunFinish) {
    const r = this.runs.get(runId)!;
    if (r.status !== 'queued' && r.status !== 'running') return;
    this.runs.set(runId, { ...r, ...f });
  }
  async markRunFailed(ws: string, runId: string, error: string, now: Date) {
    const r = this.runs.get(runId);
    if (!r || r.workspaceId !== ws || (r.status !== 'queued' && r.status !== 'running')) return;
    this.runs.set(runId, { ...r, status: 'failed', error, finishedAt: now });
  }
  async getRun(ws: string, id: string) {
    const r = this.runs.get(id);
    return r && r.workspaceId === ws ? r : undefined;
  }
  async listRuns(ws: string, agentId: string, limit: number) {
    return [...this.runs.values()].filter((r) => r.workspaceId === ws && r.agentId === agentId).reverse().slice(0, limit);
  }
  async runResults(runId: string) {
    return this.results.get(runId) ?? [];
  }
  async latestRunPerAgent(ws: string) {
    const out = new Map<string, EvalRunRecord>();
    for (const r of this.runs.values()) if (r.workspaceId === ws) out.set(r.agentId, r);
    return out;
  }
  async latestDoneRunPerAgent(ws: string) {
    const out = new Map<string, EvalRunRecord>();
    for (const r of this.runs.values()) if (r.workspaceId === ws && r.status === 'done') out.set(r.agentId, r);
    return out;
  }
  async recentRuns(ws: string, limit: number) {
    return [...this.runs.values()].filter((r) => r.workspaceId === ws).reverse().slice(0, limit);
  }
  async agentsWithEval(): Promise<EvalAgentStats[]> {
    const ids = new Set([...this.cases.values()].map((c) => c.agentId));
    return [...ids].map((agentId) => ({
      agentId,
      caseCount: [...this.cases.values()].filter((c) => c.agentId === agentId).length,
      datasetVersion: this.versions.get(agentId) ?? 1,
    }));
  }
  async reapInterrupted(error: string, now: Date) {
    let n = 0;
    for (const r of this.runs.values()) {
      if (r.status === 'queued' || r.status === 'running') {
        this.runs.set(r.id, { ...r, status: 'failed', error, finishedAt: now });
        n++;
      }
    }
    return n;
  }
}

const PR = { id: 'pr-1', title: 'Add b', body: 'PR-BODY-MARKER', headSha: 'sha-1' };

function view(over: Partial<FindingView> = {}): FindingView {
  return {
    finding: {
      id: 'finding-1',
      severity: 'WARNING',
      category: 'bug',
      title: 'Off by one!',
      file: 'src/a.ts',
      start_line: 2,
      end_line: 2,
      rationale: 'r',
      confidence: 0.9,
      kind: 'finding',
    },
    decision: 'accepted',
    agentId: AGENT,
    workspaceId: WS,
    pr: PR,
    ...over,
  };
}

const AGENT_VIEW: AgentEvalView = {
  id: AGENT,
  name: 'Reviewer',
  provider: 'openai',
  model: 'gpt-4.1',
  systemPrompt: 'SYSTEM-PROMPT-V1',
  strategy: 'single-pass',
  version: 3,
};

const REVIEW_FIXTURE = {
  verdict: 'request_changes',
  summary: 's',
  score: 50,
  findings: [
    {
      id: 'm1',
      severity: 'WARNING',
      category: 'bug',
      title: 'found it',
      file: 'src/a.ts',
      start_line: 2,
      end_line: 2,
      rationale: 'r',
      confidence: 0.9,
      kind: 'finding',
    },
  ],
};

function input(over: Partial<EvalCaseInput> = {}): EvalCaseInput {
  return {
    source_finding_id: 'finding-1',
    scope: 'file',
    head_sha: 'sha-1',
    input_sha256: inputSha256(scopedInput(DIFF, 'file', 'src/a.ts')),
    name: ' my case ',
    expectations: [{ kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 }],
    ...over,
  };
}

interface Harness {
  store: FakeStore;
  service: EvalsService;
  findings: Map<string, FindingView>;
  agent: { view: AgentEvalView; skills: LinkedSkillView[] };
  diff: { raw: string };
  scheduled: { workspaceId: string; runId: string }[];
  log: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  providerReady: ReturnType<typeof vi.fn>;
  runner: (llm?: MockLLMProvider | (() => Promise<never>)) => { runner: EvalRunner; llm: MockLLMProvider };
}

function harness(): Harness {
  const store = new FakeStore();
  const findings = new Map<string, FindingView>([['finding-1', view()]]);
  const agent = { view: { ...AGENT_VIEW }, skills: [] as LinkedSkillView[] };
  const diff = { raw: DIFF };
  const scheduled: { workspaceId: string; runId: string }[] = [];
  const log = { info: vi.fn(), warn: vi.fn() };
  const providerReady = vi.fn(async () => true);
  const uow = new MockUnitOfWork();

  const findingSource: FindingSource = { findingView: async (id) => findings.get(id) };
  const prDiff: PrDiffSource = { rawDiff: async () => diff.raw };
  const agents: AgentEvalSource = {
    getAgent: async (_ws, id) => (id === AGENT ? agent.view : undefined),
    linkedSkills: async () => agent.skills,
    listAgents: async () => [agent.view],
  };
  const service = new EvalsService({
    store,
    uow,
    findings: findingSource,
    prDiff,
    agents,
    providerReady,
    schedule: (job) => scheduled.push(job),
    now: () => NOW,
    log,
  });
  return {
    store,
    service,
    findings,
    agent,
    diff,
    scheduled,
    log,
    providerReady,
    runner: (llm) => {
      const mock = llm instanceof MockLLMProvider ? llm : new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
      const load = typeof llm === 'function' ? llm : async () => mock;
      return { runner: new EvalRunner({ store, uow, llm: load, now: () => NOW, log }), llm: mock };
    },
  };
}

async function seedCase(h: Harness, over: Partial<EvalCaseInput> = {}) {
  return h.service.createCase(WS, AGENT, input(over));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function code(p: Promise<unknown>): Promise<{ code?: string; statusCode?: number; details?: unknown }> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  return err as { code?: string; statusCode?: number; details?: unknown };
}

describe('EvalsService drafts and cases', () => {
  it('drafts a case from a decided finding without storing anything', async () => {
    const h = harness();
    const draft = await h.service.draft(WS, 'finding-1', 'file');
    // the draft proposes a slug name, a must_find for an accepted finding and the agent
    expect(draft).toMatchObject({
      name: 'off-by-one',
      expectation: { kind: 'must_find', file: 'src/a.ts' },
      agent: { id: AGENT, name: 'Reviewer' },
      location_in_diff: true,
      too_large: false,
      existing_case_id: null,
    });
    // scope file carries only the finding's file
    expect(draft.input_diff).not.toContain('src/b.ts');
    // a draft never writes a case
    expect(h.store.cases.size).toBe(0);
  });

  it('empties the diff of a too large draft and reports an existing case', async () => {
    const h = harness();
    h.diff.raw = DIFF + 'x'.repeat(EVAL_INPUT_MAX_BYTES);
    // saving an oversize input is refused too
    expect(await code(seedCase(h, { scope: 'pr' }))).toMatchObject({ code: 'eval_case_too_large', statusCode: 422 });
    const draft = await h.service.draft(WS, 'finding-1', 'pr');
    // the oversize diff is not sent to the client but its size is reported
    expect(draft.too_large).toBe(true);
    expect(draft.input_diff).toBe('');
    expect(draft.input_bytes).toBeGreaterThan(EVAL_INPUT_MAX_BYTES);

    h.diff.raw = DIFF;
    const created = await seedCase(h);
    // after a case exists for the finding the draft points to it
    expect((await h.service.draft(WS, 'finding-1')).existing_case_id).toBe(created.id);
  });

  it('refuses an undecided or foreign finding', async () => {
    const h = harness();
    h.findings.set('finding-1', view({ decision: 'undecided' }));
    // an undecided finding cannot become a case
    expect(await code(h.service.draft(WS, 'finding-1'))).toMatchObject({ code: 'eval_finding_undecided', statusCode: 422 });
    // a finding of another workspace looks like it does not exist
    expect(await code(h.service.draft('other-ws', 'finding-1'))).toMatchObject({ statusCode: 404 });
  });

  it('creates a case, trims the name and bumps the dataset version once', async () => {
    const h = harness();
    const before = await h.store.datasetVersion(AGENT);
    const created = await seedCase(h);
    // the stored case is the dto with a trimmed name and no run status yet
    expect(created).toMatchObject({ name: 'my case', status: 'never_run', scope: 'file', head_sha: 'sha-1', agent_id: AGENT });
    // one new case is one new dataset version
    expect(await h.store.datasetVersion(AGENT)).toBe(before + 1);
  });

  it('rejects a duplicate for the same finding with the existing id and no version bump', async () => {
    const h = harness();
    const first = await seedCase(h);
    const version = await h.store.datasetVersion(AGENT);
    const err = await code(seedCase(h));
    // the second save is a conflict that names the first case
    expect(err).toMatchObject({ code: 'eval_case_exists', statusCode: 409, details: { id: first.id } });
    // a failed save leaves the dataset version alone
    expect(await h.store.datasetVersion(AGENT)).toBe(version);
  });

  it('rejects invalid saves with the right code and field', async () => {
    const h = harness();
    // a moved PR head makes the draft stale
    expect(await code(seedCase(h, { head_sha: 'old' }))).toMatchObject({ code: 'eval_case_head_changed', statusCode: 409 });
    // must_not_flag needs explicit confirmation
    const mustNot = [{ kind: 'must_not_flag' as const, file: 'src/a.ts', start_line: 2, end_line: 2 }];
    expect(await code(seedCase(h, { expectations: mustNot }))).toMatchObject({ code: 'eval_confirmation_required', statusCode: 422 });
    // lines outside the input diff are invalid on the expectation file field
    const far = [{ kind: 'must_find' as const, file: 'src/a.ts', start_line: 90, end_line: 90 }];
    expect(await code(seedCase(h, { expectations: far }))).toMatchObject({
      code: 'eval_case_invalid',
      statusCode: 422,
      details: { field: 'expectations[0].file' },
    });
    // a must_find and a confirmed must_not_flag on the same lines overlap
    const both = [...input().expectations, ...mustNot];
    expect(await code(seedCase(h, { expectations: both, confirm_must_not_flag: true }))).toMatchObject({
      code: 'eval_expectations_overlap',
      statusCode: 422,
    });
    // nothing was stored by any failed attempt
    expect(h.store.cases.size).toBe(0);
  });

  it('updates and deletes a case, each bumping the dataset version', async () => {
    const h = harness();
    const created = await seedCase(h);
    const v0 = await h.store.datasetVersion(AGENT);
    const updated = await h.service.updateCase(WS, created.id, { name: 'renamed', expectations: input().expectations });
    // the edit is stored and bumps the version
    expect(updated.name).toBe('renamed');
    expect(await h.store.datasetVersion(AGENT)).toBe(v0 + 1);
    await h.service.deleteCase(WS, created.id);
    // delete bumps again and the case is gone
    expect(await h.store.datasetVersion(AGENT)).toBe(v0 + 2);
    expect(await code(h.service.getCase(WS, created.id))).toBeInstanceOf(NotFoundError);
  });
});

describe('EvalsService.startRun', () => {
  it('refuses a run without cases, with too many cases, with an active run and without a key', async () => {
    const h = harness();
    // no cases
    expect(await code(h.service.startRun(WS, AGENT))).toMatchObject({ code: 'eval_no_cases', statusCode: 422 });

    await seedCase(h);
    h.providerReady.mockResolvedValueOnce(false);
    // missing key names the provider and creates nothing
    expect(await code(h.service.startRun(WS, AGENT))).toMatchObject({ code: 'no_api_key', statusCode: 400, details: { provider: 'openai' } });
    expect(h.store.runs.size).toBe(0);
    expect(h.scheduled).toHaveLength(0);

    const run = await h.service.startRun(WS, AGENT);
    // a second run while one is queued is a conflict naming the active run
    expect(await code(h.service.startRun(WS, AGENT))).toMatchObject({ code: 'eval_run_active', statusCode: 409, details: { id: run.id } });

    const big = harness();
    for (let i = 0; i <= EVAL_MAX_CASES; i++) {
      big.store.cases.set(`c${i}`, { ...(await seedCaseRecord(big)), id: `c${i}`, sourceFindingId: `f${i}` });
    }
    // one case over the cap is refused
    expect(await code(big.service.startRun(WS, AGENT))).toMatchObject({ code: 'eval_too_many_cases', statusCode: 422 });
  });

  it('freezes config with enabled skills only and schedules one job after queuing', async () => {
    const h = harness();
    await seedCase(h);
    h.agent.skills = [
      { id: 's1', name: 'On', description: 'd', body: 'ENABLED-BODY', version: 2, enabled: true },
      { id: 's2', name: 'Off', description: 'd', body: 'DISABLED-BODY', version: 1, enabled: false },
    ];
    const summary = await h.service.startRun(WS, AGENT);
    // the run is queued with the agent's version and the case count
    expect(summary).toMatchObject({ status: 'queued', agent_name: 'Reviewer', agent_version: 3, case_count: 1 });
    const stored = h.store.runs.get(summary.id)!;
    // only the enabled skill is copied into the frozen config
    expect(stored.config.skills.map((s) => s.id)).toEqual(['s1']);
    expect(stored.config.system_prompt).toBe('SYSTEM-PROMPT-V1');
    // exactly one background job is scheduled for the new run
    expect(h.scheduled).toEqual([{ workspaceId: WS, runId: summary.id }]);
  });
});

async function seedCaseRecord(h: Harness): Promise<EvalCaseRecord> {
  const c = await seedCase(h);
  const rec = h.store.cases.get(c.id)!;
  h.store.cases.delete(c.id);
  return rec;
}

describe('EvalRunner', () => {
  it('scores from the frozen snapshot even when agent and case change after startRun', async () => {
    const h = harness();
    await seedCase(h);
    h.agent.skills = [{ id: 's1', name: 'On', description: 'd', body: 'ENABLED-BODY', version: 1, enabled: true }];
    const { id } = await h.service.startRun(WS, AGENT);

    // edits after the run was queued: new prompt, case diff replaced
    h.agent.view = { ...h.agent.view, systemPrompt: 'LIVE-EDIT-PROMPT' };
    const caseId = [...h.store.cases.keys()][0]!;
    h.store.cases.set(caseId, { ...h.store.cases.get(caseId)!, inputDiff: 'LIVE-EDIT-DIFF' });

    const { runner, llm } = h.runner();
    await runner.execute(WS, id);

    const sent = JSON.stringify(llm.calls.map((c) => c.req));
    // the model saw the snapshot prompt, skill and diff
    expect(sent).toContain('SYSTEM-PROMPT-V1');
    expect(sent).toContain('ENABLED-BODY');
    expect(sent).toContain('const b = 2;');
    // and nothing from the live edits
    expect(sent).not.toContain('LIVE-EDIT');

    const run = h.store.runs.get(id)!;
    // the grounded finding matches the expectation, so the run is done and passed
    expect(run).toMatchObject({ status: 'done', casesFinished: 1, casesPassed: 1, recall: 1, precision: 1 });
    // started and finished timestamps come from the injected clock
    expect(run.finishedAt).toEqual(NOW);
  });

  it('sends the PR body outside the system prompt and logs one entry without prompt or diff text', async () => {
    const h = harness();
    await seedCase(h);
    const { id } = await h.service.startRun(WS, AGENT);
    const { runner, llm } = h.runner();
    await runner.execute(WS, id);

    const req = llm.calls.find((c) => c.method === 'completeStructured')!.req as { messages: { role: string; content: string }[] };
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    // untrusted PR text is never part of the system message
    expect(system).not.toContain('PR-BODY-MARKER');
    // but the model still receives it as data
    expect(JSON.stringify(req.messages)).toContain('PR-BODY-MARKER');

    const finished = h.log.info.mock.calls.filter((c) => c[1] === EVAL_RUN_LOG_MESSAGE);
    // exactly one finish entry is written per run
    expect(finished).toHaveLength(1);
    const payload = JSON.stringify(finished[0]![0]);
    // it carries ids and counts, not prompt, diff or finding text
    expect(payload).toContain(id);
    expect(payload).not.toContain('SYSTEM-PROMPT-V1');
    expect(payload).not.toContain('const b = 2;');
    expect(payload).not.toContain('found it');
  });

  it('records a failing case as errored, keeps going, and fails the run when nothing was scored', async () => {
    const h = harness();
    await seedCase(h);
    const { id } = await h.service.startRun(WS, AGENT);
    const failing = new MockLLMProvider('openai', { structuredError: new Error('503 at /Users/gene/secret/file.ts') });
    const { runner } = h.runner(failing);
    await runner.execute(WS, id);

    const run = h.store.runs.get(id)!;
    // every case errored: the run failed with a redacted error and the case is counted
    expect(run).toMatchObject({ status: 'failed', casesErrored: 1, casesFinished: 1 });
    expect(run.error).toContain('503');
    expect(run.error).not.toContain('/Users/gene');
    // the case row keeps status errored
    expect(h.store.results.get(id)![0]).toMatchObject({ status: 'errored', passed: false });
  });

  it('continues after an errored case and finishes done when another case was scored', async () => {
    const h = harness();
    await seedCase(h);
    h.findings.set('finding-2', view({ finding: { ...view().finding, id: 'finding-2' } }));
    await seedCase(h, { source_finding_id: 'finding-2' });
    const { id } = await h.service.startRun(WS, AGENT);

    const base = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
    const original = base.completeStructured.bind(base);
    let n = 0;
    vi.spyOn(base, 'completeStructured').mockImplementation(async (req) => {
      if (++n === 1) throw new Error('boom');
      return original(req);
    });
    const { runner } = h.runner(base);
    await runner.execute(WS, id);

    // the first case errored, the second was scored, so the run is done
    expect(h.store.runs.get(id)).toMatchObject({ status: 'done', casesErrored: 1, casesFinished: 2, casesPassed: 1 });
  });

  it('fails the run when the provider cannot be created', async () => {
    const h = harness();
    await seedCase(h);
    const { id } = await h.service.startRun(WS, AGENT);
    const { runner } = h.runner(async () => {
      throw new Error('no key for openai');
    });
    await runner.execute(WS, id);
    // no case was run and the run says why
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed', error: 'no key for openai', casesFinished: 0 });
  });

  it('errors a case that outlives the case timeout, and not 1 ms earlier', async () => {
    const h = harness();
    await seedCase(h);
    const { id } = await h.service.startRun(WS, AGENT);
    const gate = new Promise<never>(() => undefined);
    const stuck = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE, gate });
    const { runner } = h.runner(stuck);
    const done = runner.execute(WS, id);

    await vi.advanceTimersByTimeAsync(EVAL_CASE_TIMEOUT_MS - 1);
    // 1 ms before the cap the case is still running
    expect(h.store.runs.get(id)!.casesFinished).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    await done;
    // at the cap the case is errored and the run (no scored case) failed
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed', casesErrored: 1 });
  });
});

describe('EvalsService reads', () => {
  async function finishedRun(h: Harness) {
    const { id } = await h.service.startRun(WS, AGENT);
    await h.runner().runner.execute(WS, id);
    return id;
  }

  it('compare refuses the same run and an unfinished run', async () => {
    const h = harness();
    await seedCase(h);
    const a = await finishedRun(h);
    const queued = await h.service.startRun(WS, AGENT);
    // a run cannot be compared with itself
    expect(await code(h.service.compare(WS, { base: a, head: a }))).toMatchObject({ code: 'eval_compare_invalid', statusCode: 422 });
    // a queued run cannot be compared yet
    expect(await code(h.service.compare(WS, { base: a, head: queued.id }))).toMatchObject({ code: 'eval_compare_invalid' });
    // an unknown run is a 404
    expect(await code(h.service.compare(WS, { base: a, head: 'nope' }))).toBeInstanceOf(NotFoundError);
  });

  it('compare of two done runs reports same_dataset and zero deltas', async () => {
    const h = harness();
    await seedCase(h);
    const a = await finishedRun(h);
    const b = await finishedRun(h);
    const cmp = await h.service.compare(WS, { base: a, head: b });
    // the dataset did not change between the runs
    expect(cmp.same_dataset).toBe(true);
    expect(cmp.deltas.cases_passed).toBe(0);
    expect(cmp.cases.map((c) => c.label)).toEqual(['unchanged_pass']);
  });

  it('dashboard marks the agent stale once the dataset changes after its last done run', async () => {
    const h = harness();
    const c = await seedCase(h);
    await finishedRun(h);
    // fresh right after a done run
    expect((await h.service.dashboard(WS)).agents[0]).toMatchObject({ stale: false, case_count: 1 });
    await h.service.updateCase(WS, c.id, { name: 'edited', expectations: input().expectations });
    const row = (await h.service.dashboard(WS)).agents[0]!;
    // an edited case makes the last run stale
    expect(row.stale).toBe(true);
    // the latest done run is still reported
    expect(row.latest_done_run).not.toBeNull();
  });

  it('reapInterrupted fails queued and running runs on boot', async () => {
    const h = harness();
    await seedCase(h);
    const { id } = await h.service.startRun(WS, AGENT);
    // one interrupted run is reaped
    expect(await h.service.reapInterrupted()).toBe(1);
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed', error: EVAL_RUN_INTERRUPTED });
    // nothing left to reap the second time
    expect(await h.service.reapInterrupted()).toBe(0);
  });

  it('unknown agent is a 404 for list and start', async () => {
    const h = harness();
    // an agent of no workspace cannot have cases or runs
    expect(await code(h.service.listCases(WS, 'missing'))).toBeInstanceOf(NotFoundError);
    expect(await code(h.service.startRun(WS, 'missing'))).toBeInstanceOf(NotFoundError);
  });
});

// ---- follow-up coverage: SPEC-21 AC-18, AC-40, AC-56 and fix round 1 (CR-1, CR-4) ----

describe('EvalsService follow-ups', () => {
  it('AC-18: updating a case changes name, notes and expectations only, never the frozen input', async () => {
    const h = harness();
    const created = await seedCase(h);
    const before = h.store.cases.get(created.id)!;
    const moved = [{ kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: 3 }];
    const updated = await h.service.updateCase(WS, created.id, { name: 'renamed', notes: 'n', expectations: moved });
    const after = h.store.cases.get(created.id)!;
    // the editable fields are stored
    expect(updated).toMatchObject({ name: 'renamed', notes: 'n', expectations: moved });
    // the frozen input diff is unchanged
    expect(after.inputDiff).toBe(before.inputDiff);
    // the frozen PR title and body are unchanged
    expect([after.prTitle, after.prBody, after.headSha]).toEqual([before.prTitle, before.prBody, before.headSha]);
  });

  it('CR-1: an expectation spanning more than the line cap is a 422 on that end_line field', async () => {
    const h = harness();
    const wide = [{ kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: 2 + EVAL_MAX_LINE_SPAN + 1 }];
    // create refuses it with eval_case_invalid naming expectations[0].end_line
    expect(await code(seedCase(h, { expectations: wide }))).toMatchObject({
      code: 'eval_case_invalid',
      statusCode: 422,
      details: { field: 'expectations[0].end_line' },
    });
    const created = await seedCase(h);
    // update applies the same rule
    expect(await code(h.service.updateCase(WS, created.id, { name: 'x', expectations: wide }))).toMatchObject({
      code: 'eval_case_invalid',
      details: { field: 'expectations[0].end_line' },
    });
  });

  it('AC-40: a running run reports cases_finished in its summary before it is done', async () => {
    const h = harness();
    await seedCase(h);
    h.findings.set('finding-2', view({ finding: { ...view().finding, id: 'finding-2' } }));
    await seedCase(h, { source_finding_id: 'finding-2' });
    const { id } = await h.service.startRun(WS, AGENT);

    const base = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
    const original = base.completeStructured.bind(base);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let secondStarted: () => void = () => undefined;
    const reachedSecond = new Promise<void>((resolve) => (secondStarted = resolve));
    let n = 0;
    vi.spyOn(base, 'completeStructured').mockImplementation(async (req) => {
      if (++n === 2) {
        secondStarted();
        await gate;
      }
      return original(req);
    });
    const done = h.runner(base).runner.execute(WS, id);
    await reachedSecond;

    const mid = (await h.service.getRun(WS, id)).summary;
    // while the second case is in flight the run is running with one case finished
    expect(mid).toMatchObject({ status: 'running', case_count: 2, cases_finished: 1 });
    release();
    await done;
    // after the last case the same field reaches the case count
    expect((await h.service.getRun(WS, id)).summary).toMatchObject({ status: 'done', cases_finished: 2 });
  });

  it('AC-56: the dashboard lists the 20 newest runs of the workspace, each with its agent name', async () => {
    const h = harness();
    await seedCase(h);
    const ids: string[] = [];
    for (let i = 0; i < EVAL_RECENT_RUNS + 2; i++) {
      const { id } = await h.service.startRun(WS, AGENT);
      await h.runner().runner.execute(WS, id);
      ids.push(id);
    }
    const recent = (await h.service.dashboard(WS)).recent_runs;
    // only the newest EVAL_RECENT_RUNS runs are returned, newest first
    expect(recent.map((r) => r.id)).toEqual(ids.slice(-EVAL_RECENT_RUNS).reverse());
    // every entry carries the name of its agent
    expect(recent.every((r) => r.agent_name === 'Reviewer')).toBe(true);
  });
});

describe('EvalRunner when finishing the run fails (CR-4)', () => {
  async function queued(h: Harness) {
    await seedCase(h);
    return (await h.service.startRun(WS, AGENT)).id;
  }

  it('marks the run failed through markRunFailed so the agent is not blocked', async () => {
    const h = harness();
    const id = await queued(h);
    vi.spyOn(h.store, 'finishRun').mockRejectedValue(new Error('db down'));
    await h.runner().runner.execute(WS, id);
    // the run left `running` and keeps the storage error
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed' });
    expect(h.store.runs.get(id)!.error).toContain('db down');
    // so a new run can be queued for the agent (no 409)
    expect((await h.service.startRun(WS, AGENT)).status).toBe('queued');
  });

  it('retries the update once after the pause, and not before it', async () => {
    const h = harness();
    const id = await queued(h);
    vi.spyOn(h.store, 'finishRun').mockRejectedValue(new Error('db down'));
    const mark = vi.spyOn(h.store, 'markRunFailed').mockRejectedValueOnce(new Error('still down'));
    const done = h.runner().runner.execute(WS, id);

    await vi.advanceTimersByTimeAsync(EVAL_MARK_FAILED_RETRY_MS - 1);
    // 1 ms before the pause ends only the first attempt happened
    expect(mark).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    // the second attempt ran and closed the run
    expect(mark).toHaveBeenCalledTimes(2);
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed' });
  });

  it('logs a warning and gives up after two failed attempts', async () => {
    const h = harness();
    const id = await queued(h);
    vi.spyOn(h.store, 'finishRun').mockRejectedValue(new Error('db down'));
    const mark = vi.spyOn(h.store, 'markRunFailed').mockRejectedValue(new Error('still down'));
    const done = h.runner().runner.execute(WS, id);
    await vi.advanceTimersByTimeAsync(EVAL_MARK_FAILED_RETRY_MS);
    // execute still settles without throwing
    await expect(done).resolves.toBeUndefined();
    // exactly two attempts were made
    expect(mark).toHaveBeenCalledTimes(2);
    const warned = h.log.warn.mock.calls.filter((c) => c[1] === 'evals: could not mark crashed run as failed');
    // the give-up is logged once with the run id
    expect(warned).toHaveLength(1);
    expect(JSON.stringify(warned[0]![0])).toContain(id);
  });
});

describe('EvalRunner when the run cannot be started (CR-5)', () => {
  async function queued(h: Harness) {
    await seedCase(h);
    return (await h.service.startRun(WS, AGENT)).id;
  }

  it('closes a queued run through markRunFailed when getRun throws, without throwing or a 409 afterwards', async () => {
    const h = harness();
    const id = await queued(h);
    const read = vi.spyOn(h.store, 'getRun').mockRejectedValue(new Error('db down on read'));
    const { runner, llm } = h.runner();
    const mark = vi.spyOn(h.store, 'markRunFailed');
    // the run was still queued when execute began
    expect(h.store.runs.get(id)!.status).toBe('queued');

    // execute swallows the storage error
    await expect(runner.execute(WS, id)).resolves.toBeUndefined();

    // the unread run is closed by the plain UPDATE, which accepts a queued run
    expect(mark).toHaveBeenCalledTimes(1);
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed' });
    expect(h.store.runs.get(id)!.error).toContain('db down on read');
    // no model call was made
    expect(llm.calls).toHaveLength(0);
    read.mockRestore();
    // the agent is not blocked: a new start does not get 409
    expect((await h.service.startRun(WS, AGENT)).status).toBe('queued');
  });

  it('closes the run when markRunning throws, without throwing or a 409 afterwards', async () => {
    const h = harness();
    const id = await queued(h);
    vi.spyOn(h.store, 'markRunning').mockRejectedValue(new Error('db down on start'));

    // execute swallows the storage error
    await expect(h.runner().runner.execute(WS, id)).resolves.toBeUndefined();

    // the run left `queued` and keeps the storage error
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed' });
    expect(h.store.runs.get(id)!.error).toContain('db down on start');
    // the agent is not blocked: a new start does not get 409
    expect((await h.service.startRun(WS, AGENT)).status).toBe('queued');
  });

  it('falls back to markRunFailed when markRunning throws and finishing the run fails too', async () => {
    const h = harness();
    const id = await queued(h);
    vi.spyOn(h.store, 'markRunning').mockRejectedValue(new Error('db down on start'));
    vi.spyOn(h.store, 'finishRun').mockRejectedValue(new Error('db down on finish'));
    const mark = vi.spyOn(h.store, 'markRunFailed');

    // execute still settles without throwing
    await expect(h.runner().runner.execute(WS, id)).resolves.toBeUndefined();

    // the fallback UPDATE closed the run
    expect(mark).toHaveBeenCalledTimes(1);
    expect(h.store.runs.get(id)).toMatchObject({ status: 'failed' });
  });
});

const QUOTED_DIFF = [
  'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"',
  'index 111..222 100644',
  '--- "a/src/caf\\303\\251.ts"',
  '+++ "b/src/caf\\303\\251.ts"',
  '@@ -1,2 +1,3 @@',
  ' const a = 1;',
  '+const b = 2;',
  ' const c = 3;',
  'diff --git a/src/b.ts b/src/b.ts',
  'index 333..444 100644',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1,1 +1,2 @@',
  ' x',
  '+y',
  '',
].join('\n');

describe('EvalsService with a git-quoted non-ASCII path (CR-11)', () => {
  it('drafts a non-empty file-scope input for src/café.ts and saves it', async () => {
    const h = harness();
    h.diff.raw = QUOTED_DIFF;
    const finding = { ...view().finding, file: 'src/café.ts' };
    h.findings.set('finding-1', view({ finding }));

    const draft = await h.service.draft(WS, 'finding-1', 'file');
    // the draft shows the quoted file's own diff and sees the finding's lines in it
    expect(draft.input_diff).toContain('+const b = 2;');
    expect(draft.input_diff).toContain('+++ b/src/café.ts');
    expect(draft.location_in_diff).toBe(true);
    // the other file is not part of the file scope
    expect(draft.input_diff).not.toContain('src/b.ts');

    const created = await h.service.createCase(WS, AGENT, {
      ...input(),
      input_sha256: draft.input_sha256,
      expectations: [{ kind: 'must_find', file: 'src/café.ts', start_line: 2, end_line: 2 }],
    });
    // the save passes validation and stores the decoded diff
    expect(created.input_diff).toContain('+++ b/src/café.ts');
  });
});

describe('EvalsService with a finding path as the review engine stores it (CR-15)', () => {
  it('drafts and saves a file-scope case for file "b/caf\\303\\251.ts" with the decoded path', async () => {
    const h = harness();
    h.diff.raw = QUOTED_DIFF.replaceAll('src/', '');
    const finding = { ...view().finding, file: '"b/caf\\303\\251.ts"' };
    h.findings.set('finding-1', view({ finding }));

    const draft = await h.service.draft(WS, 'finding-1', 'file');
    // the file-scope input is not empty
    expect(draft.input_diff).toContain('+const b = 2;');
    // the finding's lines are found in that input
    expect(draft.location_in_diff).toBe(true);

    const created = await h.service.createCase(WS, AGENT, {
      ...input(),
      input_sha256: draft.input_sha256,
      expectations: [{ kind: 'must_find', file: 'café.ts', start_line: 2, end_line: 2 }],
    });
    // save stores the case with the decoded path
    expect(created.input_diff).toContain('+++ b/café.ts');
  });
});

describe('EvalsService.createCase input_sha256 (CR-10)', () => {
  it('accepts the sha256 of the draft and answers 409 when it does not match the rebuilt input', async () => {
    const h = harness();
    const draft = await h.service.draft(WS, 'finding-1', 'file');
    // a sha that differs from the freshly built input is a stale draft
    const err = await code(seedCase(h, { input_sha256: 'f'.repeat(64) }));
    expect(err).toMatchObject({ code: 'eval_case_head_changed', statusCode: 409 });
    // a refused save stores nothing and leaves the dataset version
    expect(h.store.cases.size).toBe(0);
    // the sha from the draft of the same diff is accepted
    const created = await seedCase(h, { input_sha256: draft.input_sha256 });
    expect(created).toMatchObject({ status: 'never_run', scope: 'file' });
  });

  it('refuses a draft whose diff changed on the same head SHA', async () => {
    const h = harness();
    const draft = await h.service.draft(WS, 'finding-1', 'file');
    // the diff source returns different content for the same head (clone / fallback drift)
    h.diff.raw = DIFF.replace('+const b = 2;', '+const b = 3;');
    // the sha from the earlier draft no longer matches, so nothing is saved
    expect(await code(seedCase(h, { input_sha256: draft.input_sha256 }))).toMatchObject({
      code: 'eval_case_head_changed',
      statusCode: 409,
    });
    expect(h.store.cases.size).toBe(0);
  });

  it('checks the size limit before the sha, so an oversize input is 422 even with a wrong sha', async () => {
    const h = harness();
    h.diff.raw = DIFF + 'x'.repeat(EVAL_INPUT_MAX_BYTES);
    // too large wins over the sha mismatch
    expect(await code(seedCase(h, { scope: 'pr', input_sha256: 'f'.repeat(64) }))).toMatchObject({
      code: 'eval_case_too_large',
      statusCode: 422,
    });
  });
});

describe('EvalRunner case timeout aborts the provider (CR-9)', () => {
  it('aborts the timed-out case, refuses its next model call, and gives the next case a fresh signal', async () => {
    const h = harness();
    h.agent.view = { ...h.agent.view, strategy: 'map-reduce' };
    h.findings.set('finding-2', view({ finding: { ...view().finding, id: 'finding-2' } }));
    const pr = { scope: 'pr' as const, input_sha256: inputSha256(DIFF) };
    await seedCase(h, pr);
    await seedCase(h, { ...pr, source_finding_id: 'finding-2' });
    const { id } = await h.service.startRun(WS, AGENT);

    const base = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
    const original = base.completeStructured.bind(base);
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const signals: (AbortSignal | undefined)[] = [];
    vi.spyOn(base, 'completeStructured').mockImplementation(async (req) => {
      signals.push(req.signal);
      // only the very first call (case 1, file 1) hangs until released
      if (signals.length === 1) await gate;
      return original(req);
    });
    const { runner } = h.runner(base);
    const done = runner.execute(WS, id);

    await vi.advanceTimersByTimeAsync(EVAL_CASE_TIMEOUT_MS);
    await done;

    // case 1 timed out and is errored, case 2 was scored afterwards
    expect(h.store.results.get(id)!.map((r) => r.status)).toEqual(['errored', 'scored']);
    // the signal handed to the model for the timed-out case is aborted
    expect(signals[0]?.aborted).toBe(true);
    const callsBeforeRelease = signals.length;

    // the hung request finally returns: the engine would now review the second file of case 1
    release();
    await vi.advanceTimersByTimeAsync(0);
    // that next model call is refused by the wrapper and never reaches the provider
    expect(signals).toHaveLength(callsBeforeRelease);

    // case 2 ran on its own signal, which is not aborted
    expect(signals[1]).toBeDefined();
    expect(signals[1]).not.toBe(signals[0]);
    expect(signals[1]!.aborted).toBe(false);
  });
});

describe('EvalsService dashboard lists every enabled agent', () => {
  it('shows an enabled agent without cases as a never-run row, and hides an off agent until it has evals', async () => {
    const h = harness();
    const dash = await h.service.dashboard(WS);
    // an enabled agent with no cases or runs still gets a row
    expect(dash.agents).toHaveLength(1);
    // that row has no cases and no runs
    expect(dash.agents[0]).toMatchObject({ agent_id: AGENT, case_count: 0, latest_run: null, stale: false });

    h.agent.view = { ...h.agent.view, enabled: false };
    // an off agent without evals is not listed
    expect((await h.service.dashboard(WS)).agents).toHaveLength(0);
    await seedCase(h);
    // an off agent with a case is listed again
    expect((await h.service.dashboard(WS)).agents[0]).toMatchObject({ case_count: 1 });
  });
});

describe('EvalsService.createManualCase (Case Editor)', () => {
  const manual = (over: Partial<EvalCaseManualInput> = {}): EvalCaseManualInput => ({
    name: ' incident ',
    input_diff: DIFF.replace(/\n/g, '\r\n'),
    pr_title: ' Hotfix ',
    expectations: [{ kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 }],
    ...over,
  });

  it('saves a hand-written case without a source finding and bumps the dataset version', async () => {
    const h = harness();
    const before = await h.store.datasetVersion(AGENT);
    const c = await h.service.createManualCase(WS, AGENT, manual());
    // no finding is linked to a hand-written case
    expect(c.source_finding_id).toBeNull();
    // name and PR title are trimmed; the head is marked manual
    expect(c).toMatchObject({ name: 'incident', pr_title: 'Hotfix', head_sha: 'manual', scope: 'pr' });
    // CRLF of the pasted diff is folded to LF
    expect(c.input_diff.includes('\r')).toBe(false);
    // the dataset version moves by one
    expect(await h.store.datasetVersion(AGENT)).toBe(before + 1);
  });

  it('refuses text that is not a unified diff, an empty PR title, an expectation outside the diff and an unconfirmed must_not_flag', async () => {
    const h = harness();
    // plain text is not a diff
    expect(await code(h.service.createManualCase(WS, AGENT, manual({ input_diff: 'hello' })))).toMatchObject({
      code: 'eval_case_invalid',
      details: { field: 'input_diff' },
    });
    // the PR title is required
    expect(await code(h.service.createManualCase(WS, AGENT, manual({ pr_title: '  ' })))).toMatchObject({
      code: 'eval_case_invalid',
      details: { field: 'pr_title' },
    });
    // the expectation must point at a changed line of the pasted diff
    const outside = [{ kind: 'must_find' as const, file: 'src/zzz.ts', start_line: 1, end_line: 1 }];
    expect(await code(h.service.createManualCase(WS, AGENT, manual({ expectations: outside })))).toMatchObject({
      code: 'eval_case_invalid',
    });
    // must_not_flag needs the explicit confirmation
    const mnf = [{ kind: 'must_not_flag' as const, file: 'src/a.ts', start_line: 2, end_line: 2 }];
    expect(await code(h.service.createManualCase(WS, AGENT, manual({ expectations: mnf })))).toMatchObject({
      code: 'eval_confirmation_required',
    });
    // an unknown agent is a 404
    expect(await code(h.service.createManualCase(WS, 'nope', manual()))).toMatchObject({ statusCode: 404 });
  });
});
