/**
 * T16 — repo-level facts on a real database (SPEC-15 AC-11, AC-12).
 * Real RepoIntelRepository + tmpdir clone; no network, no LLM.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { runFullIndex } from '../src/modules/repo-intel/pipeline/full.js';
import { runIncremental } from '../src/modules/repo-intel/pipeline/incremental.js';
import type { Container } from '../src/platform/container.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('repo_facts persistence (Testcontainers pg)', () => {
  let pg: PgFixture;
  let repoId: string;
  let root: string;
  let repo: RepoIntelRepository;
  const sha = { v: 'sha-1' };

  const container = () =>
    ({
      db: pg.handle.db,
      config: { repoIntelEnabled: true },
      git: { currentHead: async () => sha.v, diffNameOnly: async () => [], sync: async () => {} },
      depgraph: { buildEdges: async () => [] },
      tokenizer: { count: (s: string) => Math.ceil(s.length / 4) },
    }) as unknown as Container;

  const put = async (rel: string, body: string) => {
    await mkdir(join(root, rel, '..'), { recursive: true });
    await writeFile(join(root, rel), body);
  };
  const rows = () => pg.handle.db.select().from(t.repoFacts).where(eq(t.repoFacts.repoId, repoId));

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    repo = new RepoIntelRepository(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'facts-it-'));
    sha.v = 'sha-1';
    await put('src/a.ts', 'export function a() { return 1; }\n');
    await put('package-lock.json', '{}');
    await put('package.json', JSON.stringify({ scripts: { dev: 'node a.js' } }));
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const name = `f-${Math.random().toString(36).slice(2, 8)}`;
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name, fullName: `acme/${name}`, clonePath: root })
      .returning();
    repoId = r!.id;
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('indexing records facts; re-indexing replaces them in a single row (AC-12)', async () => {
    await runFullIndex(container(), repo, { repoId });
    let all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]!.facts).toMatchObject({ packageManager: 'npm', scripts: [{ name: 'dev', command: 'node a.js' }] });
    const firstAt = all[0]!.recordedAt;

    await rm(join(root, 'package-lock.json'));
    await put('pnpm-lock.yaml', '');
    await put('package.json', JSON.stringify({ scripts: { start: 'node b.js' } }));
    sha.v = 'sha-2';
    await runFullIndex(container(), repo, { repoId });
    all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]!.facts).toMatchObject({ packageManager: 'pnpm', scripts: [{ name: 'start', command: 'node b.js' }] });
    expect(all[0]!.recordedAt.getTime()).toBeGreaterThanOrEqual(firstAt.getTime());
  });

  it('Resync on the same SHA rewrites the facts; the facts survive a "restart" via the facade (AC-11, AC-12)', async () => {
    await runFullIndex(container(), repo, { repoId });
    await put('yarn.lock', '');
    await rm(join(root, 'package-lock.json'));
    // same SHA, status full: only Resync (healIncomplete) rewrites the row
    await runIncremental(container(), repo, { repoId }, { healIncomplete: true });
    expect((await rows())[0]!.facts).toMatchObject({ packageManager: 'yarn' });

    // "restart": a brand-new service + repository over the same database, no re-index
    const fresh = new RepoIntelService(container());
    const snap = await fresh.getTourSnapshot(repoId);
    expect(snap.enabled).toBe(true);
    expect(snap.repoFacts).toMatchObject({ packageManager: 'yarn' });
    expect(snap.state?.status).toBe('full');
  });

  it('deleting the repo removes its facts (cascade)', async () => {
    await runFullIndex(container(), repo, { repoId });
    expect(await rows()).toHaveLength(1);
    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));
    expect(await rows()).toHaveLength(0);
  });
});
