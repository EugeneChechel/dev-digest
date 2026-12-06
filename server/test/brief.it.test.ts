/**
 * T6 — PR brief routes against real Postgres (SPEC-17 AC-1…AC-7, AC-36, AC-41, AC-42, AC-55…AC-62;
 * NFR-1 (GET reads stored data only), NFR-7). Model and GitHub are mocks; intent/blast facades are fakes.
 * The p95 latency of GET is not asserted: wall-clock bounds are flaky under shared CI load.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { PrBriefResponse, type PrBriefRecord } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { BriefRepository } from '../src/modules/brief/repository.js';
import {
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const OUTPUT = {
  summary: 'Adds a limiter.',
  risks: [{ kind: 'config', title: 'Key', explanation: 'x', severity: 'high', file_refs: ['src/config.ts'] }],
  review_focus: [{ file: 'src/config.ts', line: 11, reason: 'literal key' }],
};
const PATCH = '@@ -10,3 +10,4 @@\n   port: 3000,\n+  key: "x",\n   url: y,';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

d('PR brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let prId: string;
  let llm: MockLLMProvider;
  let github: MockGitHubClient;
  let getPullRequest: ReturnType<typeof vi.spyOn>;
  let getIssue: ReturnType<typeof vi.spyOn>;

  const intel = {
    getBlastRadius: async () => ({
      changedSymbols: [], callers: [], impactedEndpoints: [], degraded: true, reason: 'no_data',
    }),
  } as unknown as RepoIntel;

  const app = (o: { env?: 'test' | 'development'; secrets?: MockSecretsProvider; llmMap?: Record<string, MockLLMProvider> } = {}) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: o.env ?? 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        repoIntel: intel,
        github,
        llm: o.llmMap ?? { openai: llm, anthropic: llm, openrouter: llm },
        ...(o.secrets ? { secrets: o.secrets } : {}),
      },
    });

  const structuredCalls = () => llm.calls.filter((c) => c.method === 'completeStructured').length;
  const setBrief = async (fn: (b: PrBriefRecord) => unknown) => {
    const [row] = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    await pg.handle.db.update(t.prBrief).set({ json: fn(row!.json as PrBriefRecord) }).where(eq(t.prBrief.prId, prId));
  };

  async function newPr(ws: string, files = true) {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws, repoId, number: Math.floor(Math.random() * 1e6), title: 'Add limiter', author: 'a',
        branch: 'f', base: 'main', headSha: 'abc', additions: 1, deletions: 0, filesCount: 1,
        status: 'needs_review', body: 'Because abuse.',
      })
      .returning();
    if (files) {
      await pg.handle.db.insert(t.prFiles).values([
        { prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: PATCH, status: 'modified' },
      ]);
    }
    return pr!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'brief-api', fullName: 'acme/brief-api' })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  beforeEach(async () => {
    llm = new MockLLMProvider('openai', { structured: OUTPUT });
    github = new MockGitHubClient();
    getPullRequest = vi.spyOn(github, 'getPullRequest');
    getIssue = vi.spyOn(github, 'getIssue');
    prId = await newPr(workspaceId);
  });

  it('GET is null before generation; POST stores and returns the brief; GET then returns it without any model or GitHub call', async () => {
    const a = await app();
    const empty = await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(empty.statusCode).toBe(200);
    expect(PrBriefResponse.parse(empty.json())).toEqual({ brief: null });

    const post = await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(post.statusCode).toBe(200);
    const created = PrBriefResponse.parse(post.json()).brief!;
    expect(created.metadata).toMatchObject({ head_sha: 'abc', llm_calls: 1, stale: false });
    expect(created.risks[0]!.file_refs).toEqual(['src/config.ts']);
    expect(structuredCalls()).toBe(1);

    getPullRequest.mockClear();
    getIssue.mockClear();
    const got = await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(PrBriefResponse.parse(got.json()).brief).toEqual(created);
    expect(structuredCalls()).toBe(1);
    expect(getPullRequest).not.toHaveBeenCalled();
    expect(getIssue).not.toHaveBeenCalled();
    await a.close();
  });

  it('survives a restart (a second app reads the same brief) and a new POST replaces it', async () => {
    const a = await app();
    await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    await a.close();

    const b = await app();
    const read = PrBriefResponse.parse((await b.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json()).brief!;
    expect(read.summary).toBe('Adds a limiter.');

    llm = new MockLLMProvider('openai', { structured: { ...OUTPUT, summary: 'Second version.' } });
    const c = await app();
    await c.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    const after = PrBriefResponse.parse((await c.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json()).brief!;
    expect(after.summary).toBe('Second version.');
    const rows = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    expect(rows).toHaveLength(1);
    await Promise.all([b.close(), c.close()]);
  });

  it('404 for an unknown PR and for a PR of another workspace, 422 for a non-uuid id — on both routes', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'x', name: 'y', fullName: 'x/y' })
      .returning();
    const [foreign] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: other!.id, repoId: repo!.id, number: 1, title: 'T', author: 'a', branch: 'f', base: 'main',
        headSha: 'abc', additions: 0, deletions: 0, filesCount: 0, status: 'needs_review', body: '',
      })
      .returning();
    const a = await app();
    for (const method of ['GET', 'POST'] as const) {
      expect((await a.inject({ method, url: `/pulls/${randomUUID()}/brief` })).statusCode).toBe(404);
      expect((await a.inject({ method, url: `/pulls/${foreign!.id}/brief` })).statusCode).toBe(404);
      expect((await a.inject({ method, url: '/pulls/not-a-uuid/brief' })).statusCode).toBe(422);
    }
    expect(structuredCalls()).toBe(0);
    await a.close();
  });

  it('422 brief_no_files for a PR without files, with no model call', async () => {
    const empty = await newPr(workspaceId, false);
    const a = await app();
    const res = await a.inject({ method: 'POST', url: `/pulls/${empty}/brief` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('brief_no_files');
    expect(structuredCalls()).toBe(0);
    await a.close();
  });

  it('400 no_api_key with the provider when the risk_brief provider has no key, and no model call', async () => {
    const a = await app({ secrets: new MockSecretsProvider({}), llmMap: { anthropic: llm } });
    const res = await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('no_api_key');
    expect(JSON.stringify(res.json())).toContain('openai');
    expect(structuredCalls()).toBe(0);
    await a.close();
  });

  it('stale: head moved and generator version changed are flagged; a changed risk_brief model is not', async () => {
    const a = await app();
    await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    const get = async () => PrBriefResponse.parse((await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json()).brief!;
    expect((await get()).metadata.stale).toBe(false);

    const put = await a.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { risk_brief: { provider: 'anthropic', model: 'claude-x' } } },
    });
    expect(put.statusCode).toBe(200);
    expect((await get()).metadata).toMatchObject({ stale: false, stale_reasons: [] });

    await pg.handle.db.update(t.pullRequests).set({ headSha: 'newhead' }).where(eq(t.pullRequests.id, prId));
    expect((await get()).metadata).toMatchObject({ stale: true, stale_reasons: ['head_moved'] });
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'abc' }).where(eq(t.pullRequests.id, prId));

    await setBrief((b) => ({ ...b, metadata: { ...b.metadata, generator_version: 999 } }));
    expect((await get()).metadata).toMatchObject({ stale: true, stale_reasons: ['generator_changed'] });

    // Back to the default model for the other tests.
    await a.inject({ method: 'PUT', url: '/settings', payload: { feature_models: { risk_brief: { provider: 'openai', model: 'gpt-4.1' } } } });
    await a.close();
  });

  it('a stored value that no longer parses → 200 with brief: null', async () => {
    const a = await app();
    await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    await setBrief(() => ({ summary: 42, legacy: true }));
    const res = await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null });
    await a.close();
  });

  it('a failed generation (502) leaves the previous brief untouched', async () => {
    const a = await app();
    await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    const before = (await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json();

    llm = new MockLLMProvider('openai', { structuredError: new Error('provider down') });
    const b = await app();
    const res = await b.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('brief_model_failed');
    expect(structuredCalls()).toBe(1);
    expect((await b.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json()).toEqual(before);
    await Promise.all([a.close(), b.close()]);
  });

  it('a second POST during a running generation → 409 brief_generating', async () => {
    let release!: () => void;
    llm = new MockLLMProvider('openai', { structured: OUTPUT, gate: new Promise<void>((r) => (release = r)) });
    const a = await app();
    const first = a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    await vi.waitFor(() => expect(structuredCalls()).toBe(1));
    const second = await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('brief_generating');
    release();
    expect((await first).statusCode).toBe(200);
    expect(structuredCalls()).toBe(1);
    await a.close();
  });

  it('the client disconnecting mid-generation does not cancel it: the brief is stored', async () => {
    let release!: () => void;
    llm = new MockLLMProvider('openai', { structured: OUTPUT, gate: new Promise<void>((r) => (release = r)) });
    const a = await app();
    const address = await a.listen({ port: 0, host: '127.0.0.1' });
    const ctrl = new AbortController();
    const pending = fetch(`${address}/pulls/${prId}/brief`, { method: 'POST', signal: ctrl.signal }).catch(() => null);
    await vi.waitFor(() => expect(structuredCalls()).toBe(1));
    ctrl.abort();
    await pending;
    release();
    let stored: unknown = null;
    for (let i = 0; i < 50 && !stored; i += 1) {
      await sleep(100);
      stored = (await a.inject({ method: 'GET', url: `/pulls/${prId}/brief` })).json().brief;
    }
    expect(stored).not.toBeNull();
    await a.close();
  });

  it('the PR deleted mid-generation → nothing stored, the request ends 404', async () => {
    let release!: () => void;
    llm = new MockLLMProvider('openai', { structured: OUTPUT, gate: new Promise<void>((r) => (release = r)) });
    const a = await app();
    const post = a.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    await vi.waitFor(() => expect(structuredCalls()).toBe(1));
    await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, prId));
    release();
    expect((await post).statusCode).toBe(404);
    expect(await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId))).toHaveLength(0);
    await a.close();
  });

  it('BriefRepository.save for a deleted PR returns false (real FK violation), for a live PR true', async () => {
    const repo = new BriefRepository(pg.handle.db);
    const a = await app();
    const record = (await a.inject({ method: 'POST', url: `/pulls/${prId}/brief` })).json().brief as PrBriefRecord;
    expect(await repo.save(prId, record)).toBe(true);
    await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, prId));
    expect(await repo.save(prId, record)).toBe(false);
    await a.close();
  });

  it('POST is capped at 10 per minute per workspace, not per client address', async () => {
    const a = await app({ env: 'development' });
    const codes: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await a.inject({ method: 'POST', url: `/pulls/${prId}/brief`, remoteAddress: `10.0.0.${i + 1}` });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    await a.close();
  });
});
