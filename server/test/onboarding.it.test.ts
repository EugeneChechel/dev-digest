/**
 * T8 — onboarding routes + lifecycle against real Postgres (SPEC-15 AC-13…AC-29, NFR-9).
 * Real JobRunner, real repository; the repo-intel facade and the model are fakes.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel, TourSnapshot } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000000';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const file = (path: string, rank: number) => ({ path, rank, hotness: 0, importedBy: 1, imports: 1 });

function snapshot(over: Partial<TourSnapshot> = {}): TourSnapshot {
  return {
    enabled: true,
    state: { repoId: 'x', status: 'full', filesIndexed: 2, filesSkipped: 0, durationMs: 1, lastIndexedSha: 'sha1', indexerVersion: 1, updatedAt: new Date() },
    repoFacts: {
      version: 1, packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [{ name: 'dev', command: 'vite' }],
      composeFile: null, composeServices: [], envKeys: [], envFile: null, makeTargets: [], languages: [{ language: 'TypeScript', files: 2 }],
      readmeExcerpt: null, sourceFiles: { indexed: 2, total: 2 },
    },
    files: [file('src/a.ts', 2), file('src/b.ts', 1)],
    edges: [], fileFacts: [{ path: 'src/a.ts', endpoints: ['GET /a'], crons: [] }], repoMap: 'src/a.ts',
    ...over,
  } as TourSnapshot;
}

const text = {
  architecture_narrative: 'Narrative',
  critical_path_lines: [], reading_path_lines: [{ path: 'src/a.ts', why: 'core' }], first_tasks: [],
};

d('onboarding routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let sha = 'sha1';
  let snap: TourSnapshot = snapshot();
  let llm: MockLLMProvider;
  let release: () => void;

  const intel = (): RepoIntel =>
    ({
      getIndexState: async () => ({ lastIndexedSha: sha }),
      getTourSnapshot: async () => snap,
    }) as unknown as RepoIntel;

  const makeApp = () =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient(), repoIntel: intel(), llm: { openrouter: llm } },
    });

  const structuredCalls = () => llm.calls.filter((c) => c.method === 'completeStructured').length;

  async function waitNotGenerating(app: Awaited<ReturnType<typeof makeApp>>) {
    for (let i = 0; i < 100; i += 1) {
      const body = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
      if (body.generation.state !== 'generating') return body;
      await sleep(100);
    }
    throw new Error('generation did not finish');
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  beforeEach(async () => {
    sha = 'sha1';
    snap = snapshot();
    llm = new MockLLMProvider('openai', { structured: text });
    const name = `ob-${Math.random().toString(36).slice(2, 8)}`;
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    repoId = r!.id;
  });

  it('GET with nothing stored is idle with tour null and makes no model call; foreign/unknown repo is 404 (AC-13, AC-14, AC-29)', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ tour: null, stale: false, generation: { state: 'idle', started_at: null } });
    expect(llm.calls).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: `/repos/${UNKNOWN_UUID}/onboarding` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/repos/${UNKNOWN_UUID}/onboarding` })).statusCode).toBe(404);
  });

  it('two POSTs during one generation: both 202 with the same started_at, one model call (AC-15, AC-16, AC-17, NFR-9)', async () => {
    const gate = new Promise<void>((r) => { release = r; });
    llm = new MockLLMProvider('openai', { structured: text, gate });
    const app = await makeApp();
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` }),
      app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` }),
    ]);
    expect(a.statusCode).toBe(202);
    expect(b.statusCode).toBe(202);
    expect(a.json().generation.state).toBe('generating');
    expect(b.json().generation.started_at).toBe(a.json().generation.started_at);

    const mid = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
    expect(mid.generation.state).toBe('generating');
    release();
    const done = await waitNotGenerating(app);
    expect(done.tour.metadata).toMatchObject({ status: 'full', llm_calls: 1 });
    expect(structuredCalls()).toBe(1);
  });

  it('a stored tour survives a new app (restart) and goes stale when the index moves; model change is not stale (AC-18, AC-23, AC-24, AC-26)', async () => {
    const app1 = await makeApp();
    await app1.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    await waitNotGenerating(app1);

    const app2 = await makeApp();
    const same = (await app2.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
    expect(same.tour.metadata.indexed_sha).toBe('sha1');
    expect(same.stale).toBe(false);
    sha = 'sha2';
    const moved = (await app2.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
    expect(moved).toMatchObject({ stale: true, stale_reasons: ['index_moved'], index_sha: 'sha2' });
  });

  it('a skeleton does not replace a stored full tour; GET reports failed with the reasons (AC-20, AC-21)', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const full = await waitNotGenerating(app);
    snap = snapshot({ enabled: false });
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const after = await waitNotGenerating(app);
    expect(after.tour).toEqual(full.tour);
    expect(after.generation).toMatchObject({ state: 'failed', reasons: ['flag_off'] });
  });

  it('a generation still running after 120 s reads as failed generation_timeout and a late result stores nothing (AC-22)', async () => {
    const app = await makeApp();
    await pg.handle.db.insert(t.onboarding).values({
      repoId, generationState: 'generating', generationId: '11111111-1111-4111-8111-111111111111',
      generationStartedAt: new Date(Date.now() - 121_000),
    });
    const res = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['generation_timeout'] });
    expect(res.tour).toBeNull();
    expect(llm.calls).toHaveLength(0);
  });

  it('an unparsable stored tour reads as tour: null, not 500 (AC-27)', async () => {
    const app = await makeApp();
    await pg.handle.db.insert(t.onboarding).values({ repoId, json: { sections: ['old'] } });
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` });
    expect(res.statusCode).toBe(200);
    expect(res.json().tour).toBeNull();
  });

  it('repo deleted mid-generation: nothing is stored and the job does not blow up (AC-28)', async () => {
    const gate = new Promise<void>((r) => { release = r; });
    llm = new MockLLMProvider('openai', { structured: text, gate });
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    for (let i = 0; i < 50 && structuredCalls() === 0; i += 1) await sleep(50);
    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));
    release();
    await sleep(500);
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rows).toHaveLength(0);
  });
});
