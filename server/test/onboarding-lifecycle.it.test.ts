/**
 * Onboarding lifecycle gaps of T8 on real Postgres (SPEC-15 AC-28, AC-65, AC-26, AC-75).
 * Repo-intel facade and model are fakes; the JobRunner and the repository are real.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel, TourSnapshot } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';
import { OnboardingRepository } from '../src/modules/onboarding/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const file = (path: string, rank: number) => ({ path, rank, hotness: 0, importedBy: 1, imports: 1 });

function snapshot(over: Partial<TourSnapshot> = {}): TourSnapshot {
  return {
    enabled: true,
    state: { repoId: 'x', status: 'full', filesIndexed: 2, filesSkipped: 0, durationMs: 1, lastIndexedSha: 'sha1', indexerVersion: 1, updatedAt: new Date() },
    repoFacts: {
      version: 1, packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [], composeFile: null, composeServices: [], envKeys: [], envFile: null,
      makeTargets: [], languages: [{ language: 'TypeScript', files: 2 }], readmeExcerpt: null, sourceFiles: { indexed: 2, total: 2 },
    },
    files: [file('src/a.ts', 2), file('src/b.ts', 1)],
    edges: [], fileFacts: [], repoMap: 'src/a.ts',
    ...over,
  } as TourSnapshot;
}

const text = { architecture_narrative: 'N', critical_path_lines: [], reading_path_lines: [{ path: 'src/a.ts', why: 'core' }], first_tasks: [] };

d('onboarding lifecycle (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let snap: TourSnapshot;
  let llm: MockLLMProvider;
  let indexUnreadable = false;

  const makeApp = () =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        repoIntel: { getIndexState: async () => ({ lastIndexedSha: 'sha1' }), getTourSnapshot: async () => { if (indexUnreadable) throw new Error('index read failed'); return snap; } } as unknown as RepoIntel,
        llm: { openrouter: llm },
      },
    });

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
    snap = snapshot();
    indexUnreadable = false;
    llm = new MockLLMProvider('openai', { structured: text });
    const name = `ob2-${Math.random().toString(36).slice(2, 8)}`;
    const [r] = await pg.handle.db.insert(t.repos).values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` }).returning();
    repoId = r!.id;
  });

  it('repo deleted mid-generation: no error log, one info entry with outcome discarded (AC-28, AC-75)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    llm = new MockLLMProvider('openai', { structured: text, gate });
    const app = await makeApp();
    const info = vi.spyOn(app.log, 'info');
    const error = vi.spyOn(app.log, 'error');
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    for (let i = 0; i < 50 && llm.calls.filter((c) => c.method === 'completeStructured').length === 0; i += 1) await sleep(50);
    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));
    release();
    await sleep(500);
    const entries = info.mock.calls.filter((c) => c[1] === 'onboarding: generated');
    expect(entries).toHaveLength(1);
    expect(entries[0]![0]).toMatchObject({ repoId, outcome: 'discarded' });
    expect(error).not.toHaveBeenCalled();
    expect(await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId))).toHaveLength(0);
  });

  it('index without repo facts: a partial tour with repo_facts_missing, still one model call (AC-65)', async () => {
    snap = snapshot({ repoFacts: null });
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const body = await waitNotGenerating(app);
    expect(body.tour.metadata).toMatchObject({ status: 'partial', reasons: ['repo_facts_missing'], llm_calls: 1 });
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
  });

  it('a tour generated with another model is not stale (AC-26)', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const done = await waitNotGenerating(app);
    const other = { ...done.tour, metadata: { ...done.tour.metadata, model: 'someone/else-model', provider: 'anthropic' } };
    await pg.handle.db.update(t.onboarding).set({ json: other }).where(eq(t.onboarding.repoId, repoId));
    const res = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json();
    expect(res).toMatchObject({ stale: false, stale_reasons: [] });
    expect(res.tour.metadata.model).toBe('someone/else-model');
  });

  // CR-28: the "index could not be read" branch (AC-77, AC-75) on real Postgres.
  it('unreadable index on Generate: failed/index_unreadable, stored tour untouched, no model call (AC-77, AC-75)', async () => {
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const done = await waitNotGenerating(app);
    expect(done.generation.state).not.toBe('failed');
    expect(done.tour).toBeTruthy();
    const modelCalls = () => llm.calls.filter((c) => c.method === 'completeStructured').length;
    const callsBefore = modelCalls();
    const [rowBefore] = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));

    indexUnreadable = true;
    await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding` });
    const res = await waitNotGenerating(app);

    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['index_unreadable'] });
    expect(res.tour).toEqual(done.tour);
    expect(modelCalls()).toBe(callsBefore);
    const [rowAfter] = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rowAfter!.json).toEqual(rowBefore!.json);
  });

  // CR-18: the restart window is measured against the passed `now` (app clock), not the DB clock.
  it('restart: claim inside the window restarts the deadline; outside it does not', async () => {
    const repo = new OnboardingRepository(pg.handle.db);
    const claimedAt = new Date('2026-01-01T00:00:00.000Z');
    const windowMs = 120_000;
    const GEN_1 = randomUUID();
    const GEN_2 = randomUUID();
    await repo.claim(repoId, GEN_1, claimedAt, new Date(claimedAt.getTime() - windowMs));
    const inside = new Date(claimedAt.getTime() + 30_000);
    expect(await repo.restart(repoId, GEN_1, inside, windowMs)).toBe(true);
    expect((await repo.find(repoId))!.generationJobStartedAt?.toISOString()).toBe(inside.toISOString());

    // A later claim takes over the (by then stale) slot and clears the job start.
    const reclaimedAt = new Date(claimedAt.getTime() + 600_000);
    await repo.claim(repoId, GEN_2, reclaimedAt, new Date(reclaimedAt.getTime() - windowMs));
    const outside = new Date(reclaimedAt.getTime() + windowMs + 1_000);
    expect(await repo.restart(repoId, GEN_2, outside, windowMs)).toBe(false);
    expect((await repo.find(repoId))!.generationJobStartedAt).toBeNull();
  });
});
