// Covers (real Postgres via Testcontainers; skipped without Docker):
//   - migrations 0016/0017 create the eval tables and the routes work on them
//   - draft -> create -> list: dataset version bumps, a second POST for the same finding is 409 eval_case_exists
//   - validation: non-uuid ids are 422, invalid lines are 422 eval_case_invalid with the field, unknown ids are 404
//   - GET /pulls/:id/reviews carries eval_case_id for a finding with a case and null otherwise
//   - deleting the source finding keeps the case and nulls source_finding_id; deleting the agent removes its cases and runs
//   - run: POST returns 202 queued, the background runner finishes it done with metrics; history, detail, dashboard, compare read it
//   - editing a case after a run makes the dashboard row stale
//   - a second POST while a run is active is 409 eval_run_active with that run's id (partial unique index)
//   - a run left running when the server stops is failed on the next boot (reaper)
//   - no key for the provider -> 400 no_api_key and no run row; no cases -> 422 eval_no_cases
//   - POST eval-runs is capped at 5 per minute per workspace (rate limit active under development env)
//   - AC-18: PUT ignores input_diff / pr_title / pr_body; CR-1: end_line over the span cap is 422
//   - AC-56: dashboard recent_runs holds the 20 newest runs with agent_name
//   - CR-10: create with a mismatching input_sha256 is 409, a matching one 201, an oversize input 422 before the sha check
//   - CR-4: markRunFailed changes only queued / running runs of its own workspace
// The model is MockLLMProvider; GitHub is never reached. Real timers are used on purpose: the
// runner is a background job on a real database, so polling replaces a frozen clock here.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import {
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { EvalsRepository } from '../src/modules/evals/repository.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PATCH = '@@ -1,2 +1,3 @@\n const a = 1;\n+const b = 2;\n const c = 3;';
const REVIEW = {
  verdict: 'comment',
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
const EXPECTATION = { kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

d('evals routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let agentId: string;
  let prId: string;
  let findingId: string;
  let headSha: string;
  const open: FastifyInstance[] = [];

  const intel = {
    getBlastRadius: async () => ({ changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data' }),
  } as unknown as RepoIntel;

  const app = async (
    o: { env?: 'test' | 'development'; llm?: MockLLMProvider; onlyOtherProviders?: boolean } = {},
  ): Promise<FastifyInstance> => {
    const llm = o.llm ?? new MockLLMProvider('openai', { structured: REVIEW });
    const a = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: o.env ?? 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        repoIntel: intel,
        github: new MockGitHubClient(),
        llm: o.onlyOtherProviders ? { anthropic: llm, openrouter: llm } : { openai: llm, anthropic: llm, openrouter: llm },
        ...(o.onlyOtherProviders ? { secrets: new MockSecretsProvider({}) } : {}),
      },
    });
    open.push(a);
    return a;
  };

  async function newAgent(name = `agent-${randomUUID()}`) {
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openai', model: 'gpt-4.1', systemPrompt: 'review', strategy: 'single-pass' })
      .returning();
    return row!.id;
  }

  async function newFinding(decided: 'accepted' | 'dismissed' | 'undecided' = 'accepted') {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId, number: Math.floor(Math.random() * 1e6), title: 'Add b', author: 'a', branch: 'f',
        base: 'main', headSha: `sha-${randomUUID()}`, additions: 1, deletions: 0, filesCount: 1,
        status: 'needs_review', body: 'Body text',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH, status: 'modified' });
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId, kind: 'review', verdict: 'comment', summary: 's', score: 50, model: 'm' })
      .returning();
    const [finding] = await pg.handle.db
      .insert(t.findings)
      .values({
        reviewId: review!.id, file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'WARNING', category: 'bug',
        title: 'Off by one', rationale: 'r', confidence: 0.9, kind: 'finding',
        acceptedAt: decided === 'accepted' ? new Date() : null,
        dismissedAt: decided === 'dismissed' ? new Date() : null,
      })
      .returning();
    return { prId: pr!.id, headSha: pr!.headSha, findingId: finding!.id };
  }

  const body = (over: Record<string, unknown> = {}) => ({
    source_finding_id: findingId,
    scope: 'file',
    head_sha: headSha,
    name: 'off by one',
    expectations: [EXPECTATION],
    ...over,
  });

  async function createCase(a: FastifyInstance, over: Record<string, unknown> = {}, forAgent = agentId) {
    // CR-10: create echoes the sha256 of the draft's input diff.
    const draft = await a.inject({ method: 'GET', url: `/findings/${findingId}/eval-case-draft` });
    const input_sha256 = (draft.json() as { input_sha256?: string }).input_sha256 ?? 'none';
    return a.inject({ method: 'POST', url: `/agents/${forAgent}/eval-cases`, payload: { ...body(), input_sha256, ...over } });
  }

  async function waitRun(a: FastifyInstance, id: string, want: string[] = ['done', 'failed']) {
    for (let i = 0; i < 400; i++) {
      const res = await a.inject({ method: 'GET', url: `/eval-runs/${id}` });
      const detail = res.json() as { summary: { status: string } };
      if (want.includes(detail.summary.status)) return detail as Record<string, any>;
      await sleep(25);
    }
    throw new Error('run did not finish');
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'eval-api', fullName: 'acme/eval-api' })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  beforeEach(async () => {
    agentId = await newAgent();
    ({ prId, headSha, findingId } = await newFinding());
  });
  afterEach(async () => {
    await Promise.all(open.splice(0).map((a) => a.close()));
  });

  it('drafts, creates, lists and rejects a duplicate for the same finding', async () => {
    const a = await app();
    const draft = await a.inject({ method: 'GET', url: `/findings/${findingId}/eval-case-draft` });
    // the draft proposes a must_find for the accepted finding and sees its lines in the diff
    expect(draft.statusCode).toBe(200);
    expect(draft.json()).toMatchObject({
      name: 'off-by-one',
      scope: 'file',
      location_in_diff: true,
      too_large: false,
      existing_case_id: null,
      expectation: { kind: 'must_find', file: 'src/a.ts' },
      agent: { id: agentId },
    });

    const created = await createCase(a);
    // the case is stored with status never_run
    expect(created.statusCode).toBe(201);
    const caseId = (created.json() as { id: string }).id;
    expect(created.json()).toMatchObject({ agent_id: agentId, source_finding_id: findingId, status: 'never_run' });

    const dup = await createCase(a);
    // a second case for the same finding is a conflict naming the first
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ error: { code: 'eval_case_exists', details: { id: caseId } } });

    const list = await a.inject({ method: 'GET', url: `/agents/${agentId}/eval-cases` });
    // the list holds the one case and the dataset version moved once
    const listed = list.json() as { dataset_version: number; cases: unknown[] };
    expect(listed.cases).toHaveLength(1);
    expect(listed.dataset_version).toBe(1);

    const reviews = await a.inject({ method: 'GET', url: `/pulls/${prId}/reviews` });
    const findings = (reviews.json() as { findings: { id: string; eval_case_id: string | null }[] }[]).flatMap((r) => r.findings);
    // the finding now points to its case
    expect(findings.find((f) => f.id === findingId)?.eval_case_id).toBe(caseId);

    const other = await newFinding();
    const reviews2 = await a.inject({ method: 'GET', url: `/pulls/${other.prId}/reviews` });
    const f2 = (reviews2.json() as { findings: { id: string; eval_case_id: string | null }[] }[]).flatMap((r) => r.findings);
    // a finding without a case carries null
    expect(f2.find((f) => f.id === other.findingId)?.eval_case_id).toBeNull();
  });

  it('Case Editor: saves a hand-written case from a pasted diff and lists it with no source finding', async () => {
    const a = await app();
    const diff = ['diff --git a/src/x.ts b/src/x.ts', '--- a/src/x.ts', '+++ b/src/x.ts', '@@ -1,1 +1,2 @@', ' a', '+b'].join('\n');
    const res = await a.inject({
      method: 'POST',
      url: `/agents/${agentId}/eval-cases/manual`,
      payload: {
        name: 'incident',
        pr_title: 'Hotfix',
        input_diff: diff,
        expectations: [{ kind: 'must_find', file: 'src/x.ts', start_line: 2, end_line: 2 }],
      },
    });
    // the case is stored without a finding, marked as manual
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ source_finding_id: null, head_sha: 'manual', scope: 'pr' });
    const list = await a.inject({ method: 'GET', url: `/agents/${agentId}/eval-cases` });
    // it is part of the agent's eval set
    expect((list.json() as { cases: unknown[] }).cases).toHaveLength(1);
    const bad = await a.inject({
      method: 'POST',
      url: `/agents/${agentId}/eval-cases/manual`,
      payload: { name: 'x', pr_title: 't', input_diff: 'not a diff', expectations: [] },
    });
    // text that is not a unified diff is refused
    expect(bad.statusCode).toBe(422);
  });

  it('answers 422 for bad input, 404 for unknown ids and 422 for an undecided finding', async () => {
    const a = await app();
    // a non-uuid path id is a validation error
    expect((await a.inject({ method: 'GET', url: '/eval-cases/not-a-uuid' })).statusCode).toBe(422);
    // an unknown case id is not found
    expect((await a.inject({ method: 'GET', url: `/eval-cases/${randomUUID()}` })).statusCode).toBe(404);
    // an unknown agent is not found
    expect((await createCase(a, {}, randomUUID())).statusCode).toBe(404);
    // a non-uuid source finding is rejected by the contract
    expect((await createCase(a, { source_finding_id: 'x' })).statusCode).toBe(422);

    const bad = await createCase(a, { expectations: [{ ...EXPECTATION, start_line: 90, end_line: 90 }] });
    // lines outside the input diff are a domain error naming the field
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toMatchObject({ error: { code: 'eval_case_invalid', details: { field: 'expectations[0].file' } } });

    const undecided = await newFinding('undecided');
    const draft = await a.inject({ method: 'GET', url: `/findings/${undecided.findingId}/eval-case-draft` });
    // an undecided finding cannot be drafted
    expect(draft.statusCode).toBe(422);
    expect(draft.json()).toMatchObject({ error: { code: 'eval_finding_undecided' } });
    // no failed attempt stored a case
    expect(await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agentId))).toHaveLength(0);
  });

  it('keeps the case when its finding is deleted and removes cases and runs with the agent', async () => {
    const a = await app();
    const caseId = ((await createCase(a)).json() as { id: string }).id;
    await pg.handle.db.delete(t.findings).where(eq(t.findings.id, findingId));
    const kept = await a.inject({ method: 'GET', url: `/eval-cases/${caseId}` });
    // the case survives and forgets its source
    expect(kept.statusCode).toBe(200);
    expect((kept.json() as { source_finding_id: string | null }).source_finding_id).toBeNull();

    const run = (await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` })).json() as { id: string };
    await waitRun(a, run.id);
    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, agentId));
    // deleting the agent cascades to its cases and runs
    expect(await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agentId))).toHaveLength(0);
    expect(await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId))).toHaveLength(0);
  });

  it('runs in the background, then serves history, detail, compare and dashboard; an edit makes it stale', async () => {
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const a = await app({ llm });
    const caseId = ((await createCase(a)).json() as { id: string }).id;

    const post = await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    // the run is accepted as queued before any model call finishes
    expect(post.statusCode).toBe(202);
    expect(post.json()).toMatchObject({ status: 'queued', case_count: 1, dataset_version: 1 });
    const first = await waitRun(a, (post.json() as { id: string }).id);
    // the grounded finding matches the expectation: all metrics are perfect
    expect(first.summary).toMatchObject({ status: 'done', cases_passed: 1, cases_errored: 0, recall: 1, precision: 1 });
    expect(first.results[0]).toMatchObject({ status: 'scored', passed: true });
    // the model was called once for the one case
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);

    const caseRes = await a.inject({ method: 'GET', url: `/eval-cases/${caseId}` });
    // the case shows its latest status from the done run
    expect(caseRes.json()).toMatchObject({ status: 'pass', latest: { run_id: first.summary.id } });

    const second = await waitRun(a, ((await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` })).json() as { id: string }).id);
    const history = await a.inject({ method: 'GET', url: `/agents/${agentId}/eval-runs` });
    // history lists both runs, newest first
    expect((history.json() as { id: string }[]).map((r) => r.id)).toEqual([second.summary.id, first.summary.id]);

    const cmp = await a.inject({ method: 'GET', url: `/eval-runs/compare?base=${first.summary.id}&head=${second.summary.id}` });
    // two done runs of one dataset compare as the same dataset
    expect(cmp.statusCode).toBe(200);
    expect(cmp.json()).toMatchObject({ same_dataset: true, cases: [{ case_id: caseId, label: 'unchanged_pass' }] });
    // comparing a run with itself is invalid
    expect((await a.inject({ method: 'GET', url: `/eval-runs/compare?base=${first.summary.id}&head=${first.summary.id}` })).statusCode).toBe(422);

    const fresh = await a.inject({ method: 'GET', url: '/eval/dashboard' });
    const rowOf = (res: { json: () => unknown }) =>
      (res.json() as { agents: { agent_id: string; stale: boolean }[] }).agents.find((r) => r.agent_id === agentId);
    // right after a done run the agent is fresh
    expect(rowOf(fresh)?.stale).toBe(false);

    await a.inject({ method: 'PUT', url: `/eval-cases/${caseId}`, payload: { name: 'renamed', expectations: [EXPECTATION] } });
    // an edited dataset makes the last done run stale
    expect(rowOf(await a.inject({ method: 'GET', url: '/eval/dashboard' }))?.stale).toBe(true);

    const del = await a.inject({ method: 'DELETE', url: `/eval-cases/${caseId}` });
    // delete answers 204 and the case is gone
    expect(del.statusCode).toBe(204);
    expect((await a.inject({ method: 'GET', url: `/eval-cases/${caseId}` })).statusCode).toBe(404);
  });

  it('refuses a second active run, and a boot reaps the run left running', async () => {
    const stuck = new MockLLMProvider('openai', { structured: REVIEW, gate: new Promise<never>(() => undefined) });
    const a = await app({ llm: stuck });
    await createCase(a);
    const first = (await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` })).json() as { id: string };
    const second = await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    // only one queued or running run per agent
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ error: { code: 'eval_run_active', details: { id: first.id } } });
    await a.close();

    const b = await app();
    const reaped = (await b.inject({ method: 'GET', url: `/eval-runs/${first.id}` })).json() as { summary: { status: string; error: string } };
    // the next boot fails the interrupted run with the reason
    expect(reaped.summary).toMatchObject({ status: 'failed', error: 'eval_run_interrupted' });
  });

  it('answers 400 no_api_key without creating a run, and 422 without cases', async () => {
    const a = await app();
    // no cases yet
    const none = await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    expect(none.statusCode).toBe(422);
    expect(none.json()).toMatchObject({ error: { code: 'eval_no_cases' } });
    await createCase(a);
    await a.close();

    const noKey = await app({ onlyOtherProviders: true });
    const res = await noKey.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
    // the provider has no key: the error names it
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'no_api_key', details: { provider: 'openai' } } });
    // and nothing was queued
    expect(await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId))).toHaveLength(0);
  });

  it('caps POST eval-runs at 5 per minute per workspace', async () => {
    const a = await app({ env: 'development' });
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs`, remoteAddress: `10.0.0.${i + 1}` });
      codes.push(res.statusCode);
    }
    // five requests pass the limiter (here 422: no cases), the sixth is rate limited
    expect(codes.slice(0, 5).every((c) => c === 422)).toBe(true);
    expect(codes[5]).toBe(429);
  });

  it('AC-18: PUT stores name, notes and expectations but never the frozen input, PR title or body', async () => {
    const a = await app();
    const created = (await createCase(a)).json() as { id: string; input_diff: string; pr_title: string; pr_body: string };
    const put = await a.inject({
      method: 'PUT',
      url: `/eval-cases/${created.id}`,
      payload: {
        name: 'renamed',
        notes: 'why',
        expectations: [EXPECTATION],
        input_diff: 'tampered',
        pr_title: 'tampered title',
        pr_body: 'tampered body',
      },
    });
    // the edit itself is accepted
    expect(put.statusCode).toBe(200);
    const [row] = await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.id, created.id));
    // name and notes are updated
    expect([row!.name, row!.notes]).toEqual(['renamed', 'why']);
    // the stored input diff is still the one frozen at creation
    expect(row!.inputDiff).toBe(created.input_diff);
    // the stored PR title and body are still the frozen ones
    expect([row!.prTitle, row!.prBody]).toEqual([created.pr_title, created.pr_body]);
  });

  it('CR-1: an expectation spanning more than the line cap is 422 on end_line', async () => {
    const a = await app();
    const res = await createCase(a, { expectations: [{ ...EXPECTATION, end_line: 2 + 5000 + 1 }] });
    // the range is refused and the field names the offending end_line
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: 'eval_case_invalid', details: { field: 'expectations[0].end_line' } } });
  });

  it('AC-56: the dashboard returns the 20 newest runs of the workspace with agent_name', async () => {
    const a = await app();
    const name = `dash-${randomUUID()}`;
    const named = await newAgent(name);
    const base = Date.UTC(2099, 0, 1);
    const config = { agent_version: 1, provider: 'openai', model: 'gpt-4.1', system_prompt: 'p', strategy: 'single-pass', skills: [] };
    const rows = await pg.handle.db
      .insert(t.evalRuns)
      .values(
        Array.from({ length: 21 }, (_, i) => ({
          workspaceId, agentId: named, status: 'done' as const, config, datasetVersion: 1, snapshotHash: `h${i}`,
          caseCount: 1, casesFinished: 1, createdAt: new Date(base + i * 1000),
        })),
      )
      .returning();
    const newestFirst = [...rows].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime()).map((r) => r.id);
    const res = await a.inject({ method: 'GET', url: '/eval/dashboard' });
    const recent = (res.json() as { recent_runs: { id: string; agent_name: string }[] }).recent_runs;
    // only 20 runs come back, the newest first (the oldest of the 21 is cut)
    expect(recent.map((r) => r.id)).toEqual(newestFirst.slice(0, 20));
    // each entry carries the agent's name
    expect(recent.every((r) => r.agent_name === name)).toBe(true);
  });

  it('CR-4: markRunFailed closes only queued or running runs of its own workspace', async () => {
    const repo = new EvalsRepository(pg.handle.db);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${randomUUID()}` }).returning();
    const config = { agent_version: 1, provider: 'openai', model: 'gpt-4.1', system_prompt: 'p', strategy: 'single-pass', skills: [] };
    const mk = async (status: 'queued' | 'running' | 'done' | 'failed', ws = workspaceId) => {
      const [row] = await pg.handle.db
        .insert(t.evalRuns)
        .values({ workspaceId: ws, agentId: await newAgent(), status, config, datasetVersion: 1, snapshotHash: 'h', caseCount: 1 })
        .returning();
      return row!.id;
    };
    const ids = {
      queued: await mk('queued'),
      running: await mk('running'),
      done: await mk('done'),
      failed: await mk('failed'),
      foreign: await mk('running', other!.id),
    };
    const at = new Date('2026-01-15T10:00:00Z');
    for (const id of Object.values(ids)) await repo.markRunFailed(workspaceId, id, 'boom', at);
    const statusOf = async (id: string) =>
      (await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.id, id)))[0]!;

    // a queued and a running run are failed with the error and the given finish time
    for (const id of [ids.queued, ids.running]) {
      expect(await statusOf(id)).toMatchObject({ status: 'failed', error: 'boom', finishedAt: at });
    }
    // a finished run keeps its status
    expect((await statusOf(ids.done)).status).toBe('done');
    // an already failed run keeps its original (null) error
    expect(await statusOf(ids.failed)).toMatchObject({ status: 'failed', error: null });
    // a run of another workspace is not touched
    expect((await statusOf(ids.foreign)).status).toBe('running');
  });

  it('CR-10: POST eval-cases is 409 when input_sha256 differs from the rebuilt input, 201 when it matches, 422 too_large first', async () => {
    const a = await app();
    const draft = await a.inject({ method: 'GET', url: `/findings/${findingId}/eval-case-draft` });
    const sha = (draft.json() as { input_sha256: string }).input_sha256;
    // the draft carries a sha256 hex of its input
    expect(sha).toMatch(/^[0-9a-f]{64}$/);

    const stale = await createCase(a, { input_sha256: 'f'.repeat(64) });
    // a sha that does not match the rebuilt input is a stale draft
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: { code: 'eval_case_head_changed' } });
    // the refused save stored nothing
    expect(await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agentId))).toHaveLength(0);

    const ok = await createCase(a, { input_sha256: sha });
    // the matching sha saves the case
    expect(ok.statusCode).toBe(201);

    // an oversize input is refused as 422 before the sha is compared
    const big = await newFinding();
    await pg.handle.db
      .update(t.prFiles)
      .set({ patch: `${PATCH}\n+${'x'.repeat(210 * 1024)}` })
      .where(eq(t.prFiles.prId, big.prId));
    const tooBig = await a.inject({
      method: 'POST',
      url: `/agents/${agentId}/eval-cases`,
      payload: { ...body({ source_finding_id: big.findingId, head_sha: big.headSha, scope: 'pr' }), input_sha256: 'f'.repeat(64) },
    });
    expect(tooBig.statusCode).toBe(422);
    expect(tooBig.json()).toMatchObject({ error: { code: 'eval_case_too_large' } });
  });
});
