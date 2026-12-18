// Covers (SPEC-23, Multi-Agent Review, server):
//   - S23 AC-10/AC-11: at most 10 reviews of one request run at once; the 11th waits as `running`
//   - S23 AC-12/AC-13/AC-45: diff + intent once per request; one failing agent leaves the others done; traces in every status
//   - S23 AC-15/AC-18: cancel before the first model call → no call; cancel of a settled run changes nothing
//   - S23 AC-16/AC-17: cancel between two calls → no further call; cancel during a call → stays cancelled, no review
//   - S23 AC-1/AC-2/AC-3/AC-4/AC-9: agentIds start, launch order, multi-run id, single agent → null, disabled agent runs
//   - S23 AC-5/AC-6/AC-7/AC-8: 422 / 404 and nothing stored after a rejection
//   - S23 AC-19/AC-22/AC-26/AC-27/AC-28/AC-29/AC-30/AC-31/AC-41: reads, stale, history, delete, estimates
// The model is held and released by the test (gate), never by wall-clock time. No fake timers: the
// run executor talks to real Postgres, which needs real timers.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { vi } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import type { StructuredRequest, StructuredResult } from '@devdigest/shared';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF_ONE = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;
const DIFF_TWO = `${DIFF_ONE}
diff --git a/src/other.ts b/src/other.ts
--- a/src/other.ts
+++ b/src/other.ts
@@ -1,2 +1,3 @@
 a
+b
 c`;

const REVIEW = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};

/**
 * MockLLMProvider whose `Review` calls are held until the test releases them. The agent of a call
 * is read from the request's sessionId (`owner/repo#number:<agent name>`). Other calls (intent)
 * pass straight through.
 */
class GateLLM extends MockLLMProvider {
  started: string[] = [];
  failFor = new Set<string>();
  private open = false;
  private waiters: { agent: string; resolve: () => void }[] = [];

  constructor() {
    super('openai', { structured: REVIEW });
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.schemaName === 'Review') {
      const agent = (req.sessionId ?? '').slice((req.sessionId ?? '').indexOf(':') + 1);
      this.started.push(agent);
      if (!this.open) await new Promise<void>((resolve) => this.waiters.push({ agent, resolve }));
      if (this.failFor.has(agent)) throw new Error(`provider 429 for ${agent}`);
    }
    return super.completeStructured(req);
  }
  /** Let the oldest held call of this agent return. */
  release(agent: string) {
    const i = this.waiters.findIndex((w) => w.agent === agent);
    if (i >= 0) this.waiters.splice(i, 1)[0]!.resolve();
  }
  releaseAll() {
    this.open = true;
    for (const w of this.waiters.splice(0)) w.resolve();
  }
  reviewCallsOf(agent: string) {
    return this.started.filter((a) => a === agent).length;
  }
}

/** Let queued promise callbacks run, so "nothing else started" is observed after the queue settled. */
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => setImmediate(r));
};

d('Multi-Agent Review server (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoSeq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function setup(opts: { diff?: string } = {}) {
    const db = pg.handle.db;
    const llm = new GateLLM();
    const git = new MockGitClient({ diff: opts.diff ?? DIFF_ONE });
    const diffSpy = vi.spyOn(git, 'diff');
    const app = await buildApp({
      config: config(),
      db,
      overrides: { embedder: new MockEmbedder(), git, llm: { openai: llm } },
    });
    const name = `payments-api-ma-${repoSeq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 482,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    return { app, llm, git, diffSpy, pr: pr! };
  }

  type App = Awaited<ReturnType<typeof setup>>['app'];

  async function newAgent(
    app: App,
    name: string,
    extra: { enabled?: boolean; strategy?: 'single-pass' | 'map-reduce' } = {},
  ): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'review', ...extra },
    });
    return res.json().id as string;
  }

  /** Only these agents are enabled, so `all: true` targets exactly them. */
  async function onlyEnabled(ids: string[]) {
    const db = pg.handle.db;
    await db.update(t.agents).set({ enabled: false }).where(eq(t.agents.workspaceId, workspaceId));
    if (ids.length) await db.update(t.agents).set({ enabled: true }).where(inArray(t.agents.id, ids));
  }

  const statusOf = async (runId: string) =>
    (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId)))[0]!.status;

  // ---------------------------------------------------------------------------
  // Priority 1 — executor
  // ---------------------------------------------------------------------------
  it('S23 AC-10 / AC-11 / EC-6: 10 reviews run at once, the 11th waits as running until one returns', async () => {
    const { app, llm, pr } = await setup();
    const names = Array.from({ length: 11 }, (_, i) => `Cap-${String(i).padStart(2, '0')}`);
    const ids = [];
    for (const n of names) ids.push(await newAgent(app, n));
    await onlyEnabled(ids);

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } });
    const runs = res.json().runs as { run_id: string; agent_name: string }[];

    await vi.waitFor(() => expect(llm.started).toHaveLength(10));
    await flush();
    // the cap holds: no 11th review call starts while 10 are in progress
    expect(llm.started).toHaveLength(10);
    const waiting = runs.find((r) => !llm.started.includes(r.agent_name))!;
    // the waiting run is still `running`, not failed or skipped
    expect(await statusOf(waiting.run_id)).toBe('running');

    llm.release(llm.started[0]!);
    // as soon as one review returns, the waiting one starts
    await vi.waitFor(() => expect(llm.started).toContain(waiting.agent_name));

    llm.releaseAll();
    const settled = await waitForPrRuns(pg.handle.db, pr.id, { expected: 11 });
    // all 11 reviews finish
    expect(settled.filter((r) => r.status === 'done')).toHaveLength(11);
    await app.close();
  });

  it('S23 AC-12 / AC-13 / AC-45: diff and intent load once; a failing agent fails alone; every run has a trace', async () => {
    const { app, llm, diffSpy, pr } = await setup();
    const ids = [await newAgent(app, 'Ok-1'), await newAgent(app, 'Boom'), await newAgent(app, 'Ok-2')];
    const intentSpy = vi.spyOn(app.container.intent, 'ensureForReview');
    llm.failFor.add('Boom');
    llm.releaseAll();

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: ids } });
    const runs = res.json().runs as { run_id: string; agent_name: string }[];
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 3 });

    // the diff is loaded once for the whole request, not once per agent
    expect(diffSpy).toHaveBeenCalledTimes(1);
    // intent is prepared once for the whole request
    expect(intentSpy).toHaveBeenCalledTimes(1);

    const byName = Object.fromEntries(runs.map((r) => [r.agent_name, r.run_id]));
    // the other two runs completed as if nothing failed
    expect(await statusOf(byName['Ok-1']!)).toBe('done');
    expect(await statusOf(byName['Ok-2']!)).toBe('done');
    // the failing run is failed and keeps the provider error
    const [boom] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, byName['Boom']!));
    expect(boom!.status).toBe('failed');
    expect(boom!.error).toContain('provider 429 for Boom');

    for (const r of runs) {
      const trace = await app.inject({ method: 'GET', url: `/runs/${r.run_id}/trace` });
      // done and failed runs both have a readable trace
      expect(trace.statusCode).toBe(200);
      // the trace carries the run's configuration and a non-empty log
      expect(trace.json().config.model).toBe('gpt-4.1');
      expect(trace.json().log.length).toBeGreaterThan(0);
    }
    await app.close();
  });

  it('S23 AC-15 / AC-18 / EC-12 / AC-45: a run cancelled while queued never calls the model; settled runs stay unchanged', async () => {
    const { app, llm, pr } = await setup();
    const ids = [];
    for (let i = 0; i < 11; i++) ids.push(await newAgent(app, `Q-${String(i).padStart(2, '0')}`));
    await onlyEnabled(ids);

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } });
    const runs = res.json().runs as { run_id: string; agent_name: string }[];
    await vi.waitFor(() => expect(llm.started).toHaveLength(10));
    const queued = runs.find((r) => !llm.started.includes(r.agent_name))!;

    const cancel = await app.inject({ method: 'POST', url: `/runs/${queued.run_id}/cancel` });
    expect(cancel.statusCode).toBe(200);
    llm.releaseAll();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 11 });
    await flush();

    // the cancelled run made no review model call; the other ten did
    expect(llm.reviewCallsOf(queued.agent_name)).toBe(0);
    expect(llm.started).toHaveLength(10);
    // the run is cancelled, not failed or done
    expect(await statusOf(queued.run_id)).toBe('cancelled');
    // a cancelled run has a readable trace
    expect((await app.inject({ method: 'GET', url: `/runs/${queued.run_id}/trace` })).statusCode).toBe(200);

    const done = runs.find((r) => r.run_id !== queued.run_id)!;
    await app.inject({ method: 'POST', url: `/runs/${done.run_id}/cancel` });
    await app.inject({ method: 'POST', url: `/runs/${queued.run_id}/cancel` });
    // cancelling a done or already cancelled run leaves its status unchanged
    expect(await statusOf(done.run_id)).toBe('done');
    expect(await statusOf(queued.run_id)).toBe('cancelled');
    await app.close();
  });

  it('S23 AC-16: a run cancelled between two model calls makes no further call', async () => {
    const { app, llm, pr } = await setup({ diff: DIFF_TWO });
    const id = await newAgent(app, 'PerFile', { strategy: 'map-reduce' });

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: id } });
    const runId = res.json().runs[0].run_id as string;
    await vi.waitFor(() => expect(llm.started).toHaveLength(1));

    await app.inject({ method: 'POST', url: `/runs/${runId}/cancel` });
    llm.releaseAll();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    await flush();

    // the second file's model call was never made
    expect(llm.reviewCallsOf('PerFile')).toBe(1);
    // the run stays cancelled
    expect(await statusOf(runId)).toBe('cancelled');
    await app.close();
  });

  it('S23 AC-17: a run cancelled during its model call stays cancelled and stores no review', async () => {
    const { app, llm, pr } = await setup();
    const id = await newAgent(app, 'InFlight');

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: id } });
    const runId = res.json().runs[0].run_id as string;
    await vi.waitFor(() => expect(llm.started).toHaveLength(1));

    await app.inject({ method: 'POST', url: `/runs/${runId}/cancel` });
    llm.releaseAll();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    await flush();

    // the late model answer does not flip the run to done
    expect(await statusOf(runId)).toBe('cancelled');
    const reviews = await pg.handle.db.select().from(t.reviews).where(eq(t.reviews.runId, runId));
    // no review (and so no finding) is stored for the cancelled run
    expect(reviews).toHaveLength(0);
    await app.close();
  });

  // ---------------------------------------------------------------------------
  // Priority 2 — start atomicity and validation
  // ---------------------------------------------------------------------------
  it('S23 AC-1 / AC-2 / AC-3 / AC-4 / AC-9: agentIds start runs in list order under one multi-agent run; one agent → plain run', async () => {
    const { app, llm, pr } = await setup();
    llm.releaseAll();
    const a = await newAgent(app, 'Alpha');
    const off = await newAgent(app, 'Off', { enabled: false });
    const c = await newAgent(app, 'Gamma');

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: [c, off, a] } });
    const body = res.json();
    // the response already carries the multi-agent run id
    expect(body.multi_agent_run_id).toEqual(expect.any(String));
    // one run per listed agent, in list order
    expect(body.runs.map((r: { agent_name: string }) => r.agent_name)).toEqual(['Gamma', 'Off', 'Alpha']);

    const rows = await waitForPrRuns(pg.handle.db, pr.id, { expected: 3 });
    const ordered = [...rows].sort((x, y) => x.position! - y.position!);
    // every run belongs to the one multi-agent run, stored with its launch position
    expect(ordered.map((r) => [r.agentName, r.position, r.multiAgentRunId])).toEqual([
      ['Gamma', 0, body.multi_agent_run_id],
      ['Off', 1, body.multi_agent_run_id],
      ['Alpha', 2, body.multi_agent_run_id],
    ]);
    // the disabled agent is reviewed like an enabled one
    expect(ordered[1]!.status).toBe('done');

    const before = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    const single = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: [a] } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 4 });
    const after = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    // one resolved agent gives an ordinary run: null id and no multi-agent row
    expect(single.json().multi_agent_run_id).toBeNull();
    expect(after).toHaveLength(before.length);
    await app.close();
  });

  it('S23 AC-5 / AC-6: bad agentIds shapes are rejected with 422 validation_error and store nothing', async () => {
    const { app, pr } = await setup();
    const a = await newAgent(app, 'Alpha');
    const b = await newAgent(app, 'Beta');
    const many = Array.from({ length: 11 }, () => randomUUID());
    const bodies: Record<string, unknown> = {
      empty: { agentIds: [] },
      duplicate: { agentIds: [a, a] },
      'more than 10': { agentIds: many },
      'with agentId': { agentIds: [a, b], agentId: a },
      'with all': { agentIds: [a, b], all: true },
      'not a uuid': { agentIds: [a, 'nope'] },
    };
    for (const [label, payload] of Object.entries(bodies)) {
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload });
      // each invalid shape is a 422 validation_error (${label})
      expect([label, res.statusCode, res.json().error.code]).toEqual([label, 422, 'validation_error']);
    }
    const runs = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    // no run was stored by any rejected request
    expect(runs).toHaveLength(0);
    await app.close();
  });

  it('S23 AC-7 / AC-8: an unknown agent anywhere in the list is a 404 and leaves no run or multi-agent run', async () => {
    const { app, pr } = await setup();
    const a = await newAgent(app, 'Alpha');
    const b = await newAgent(app, 'Beta');

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentIds: [a, b, randomUUID()] },
    });
    // the unknown agent is reported as not_found
    expect([res.statusCode, res.json().error.code]).toEqual([404, 'not_found']);
    await flush();
    const runs = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    const multi = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id));
    // the valid agents before it were not started either
    expect([runs.length, multi.length]).toEqual([0, 0]);
    await app.close();
  });

  // ---------------------------------------------------------------------------
  // Priority 2 (cheap) — reads
  // ---------------------------------------------------------------------------
  it('S23 AC-19 / AC-22 / AC-26 / AC-27: columns keep launch order and launch names; stale follows the PR head', async () => {
    const { app, llm, pr } = await setup();
    llm.releaseAll();
    const first = await newAgent(app, 'Second-alphabetically');
    const second = await newAgent(app, 'Alpha');
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: [first, second] } });
    const multiId = res.json().multi_agent_run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });

    await app.inject({ method: 'PUT', url: `/agents/${first}`, payload: { name: 'Renamed', model: 'gpt-5' } });
    await app.inject({ method: 'DELETE', url: `/agents/${second}` });

    const run = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${multiId}` })).json();
    // one column per run, in launch order, with the name and model it was launched with
    expect(run.columns.map((c: { agent_name: string; model: string }) => [c.agent_name, c.model])).toEqual([
      ['Second-alphabetically', 'gpt-4.1'],
      ['Alpha', 'gpt-4.1'],
    ]);
    // a deleted agent leaves its column without an agent id
    expect(run.columns[1].agent_id).toBeNull();
    // the run records the head SHA it started on and is not stale yet
    expect([run.head_sha, run.stale]).toEqual(['a1b2c3d4', false]);

    await pg.handle.db.update(t.pullRequests).set({ headSha: 'ffff0000' }).where(eq(t.pullRequests.id, pr.id));
    const moved = (await app.inject({ method: 'GET', url: `/multi-agent-runs/${multiId}` })).json();
    // a new PR commit marks the run stale but keeps the recorded SHA
    expect([moved.stale, moved.head_sha]).toEqual([true, 'a1b2c3d4']);
    await app.close();
  });

  it('S23 AC-28 / AC-29 / AC-30 / AC-31 / AC-41: history of 5, 404s, run summaries, deleting the last run, estimates', async () => {
    const { app, llm, pr } = await setup();
    llm.releaseAll();
    const a = await newAgent(app, 'Alpha');
    const b = await newAgent(app, 'Beta');
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: [a, b] } });
      ids.push(res.json().multi_agent_run_id);
      await waitForPrRuns(pg.handle.db, pr.id, { expected: (i + 1) * 2 });
    }

    const history = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/multi-agent-runs` })).json();
    // the 5 newest, newest first
    expect(history.map((h: { id: string }) => h.id)).toEqual(ids.slice(1).reverse());
    // each entry names its agents
    expect(history[0].agent_names).toEqual(['Alpha', 'Beta']);

    const repoHistory = (await app.inject({ method: 'GET', url: `/repos/${pr.repoId}/multi-agent-runs` })).json();
    // the repo-wide list holds only this repo's runs (other tests use other repos), newest first, each with its PR
    expect(repoHistory.map((h: { id: string }) => h.id)).toEqual([...ids].reverse());
    expect(repoHistory[0]).toMatchObject({ pr_number: 482, pr_title: 'Add rate limiting', agent_names: ['Alpha', 'Beta'] });

    const missing = randomUUID();
    const r1 = await app.inject({ method: 'GET', url: `/multi-agent-runs/${missing}` });
    const r2 = await app.inject({ method: 'GET', url: `/pulls/${missing}/multi-agent-runs` });
    // unknown ids are 404 not_found on both read routes
    expect([r1.statusCode, r2.statusCode, r1.json().error.code]).toEqual([404, 404, 'not_found']);

    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    // every run summary carries the id of its multi-agent run
    expect(runs.every((r: { multi_agent_run_id: string | null }) => ids.includes(r.multi_agent_run_id!))).toBe(true);

    const mine = runs.filter((r: { multi_agent_run_id: string }) => r.multi_agent_run_id === ids[0]);
    await app.inject({ method: 'DELETE', url: `/runs/${mine[0].run_id}` });
    const afterOne = await app.inject({ method: 'GET', url: `/multi-agent-runs/${ids[0]}` });
    // deleting one of two runs keeps the multi-agent run with one column and no groups
    expect([afterOne.statusCode, afterOne.json().columns.length, afterOne.json().conflicts.length]).toEqual([200, 1, 0]);
    await app.inject({ method: 'DELETE', url: `/runs/${mine[1].run_id}` });
    // deleting its last run deletes the multi-agent run
    expect((await app.inject({ method: 'GET', url: `/multi-agent-runs/${ids[0]}` })).statusCode).toBe(404);

    const fresh = await newAgent(app, 'Never-ran');
    const est = (await app.inject({ method: 'GET', url: '/agents/run-estimates' })).json();
    const all = (await app.inject({ method: 'GET', url: '/agents' })).json();
    // one estimate per workspace agent
    expect(est.map((e: { agent_id: string }) => e.agent_id).sort()).toEqual(all.map((x: { id: string }) => x.id).sort());
    // an agent that never ran has no estimate, never 0
    expect(est.find((e: { agent_id: string }) => e.agent_id === fresh)).toMatchObject({
      duration_ms: null,
      cost_usd: null,
      runs_used: 0,
    });
    await app.close();
  });
});
