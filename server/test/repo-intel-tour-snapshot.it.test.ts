/**
 * getTourSnapshot on a real database (SPEC-15 AC-31, CR-5).
 * AC-31: the snapshot comes from the index, so deleting the clone changes nothing.
 * CR-5: a failed DB read propagates instead of masquerading as "no index".
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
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
import { gateBeforeCall } from '../src/modules/onboarding/domain/status.js';
import type { Container } from '../src/platform/container.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('getTourSnapshot (Testcontainers pg)', () => {
  let pg: PgFixture;
  let repoId: string;
  let root: string;
  let repo: RepoIntelRepository;

  const container = () =>
    ({
      db: pg.handle.db,
      config: { repoIntelEnabled: true },
      git: { currentHead: async () => 'sha-1', diffNameOnly: async () => [], sync: async () => {} },
      depgraph: { buildEdges: async () => [] },
      tokenizer: { count: (s: string) => Math.ceil(s.length / 4) },
    }) as unknown as Container;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    repo = new RepoIntelRepository(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tour-snap-'));
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src/a.ts'), 'export const a = 1;\n');
    await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'node a.js' } }));
    await writeFile(join(root, 'pnpm-lock.yaml'), '');
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const name = `s-${Math.random().toString(36).slice(2, 8)}`;
    const [r] = await pg.handle.db.insert(t.repos).values({ workspaceId: ws!.id, owner: 'acme', name, fullName: `acme/${name}`, clonePath: root }).returning();
    repoId = r!.id;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('an index without a clone gives the same snapshot and the same status gate (AC-31)', async () => {
    await runFullIndex(container(), repo, { repoId });
    const withClone = await new RepoIntelService(container()).getTourSnapshot(repoId);

    await rm(root, { recursive: true, force: true });
    await pg.handle.db.update(t.repos).set({ clonePath: null }).where(eq(t.repos.id, repoId));
    const without = await new RepoIntelService(container()).getTourSnapshot(repoId);

    expect(without.state?.status).toBe('full');
    expect(without.repoFacts).toMatchObject({ packageManager: 'pnpm' });
    expect(without.files.map((f) => f.path)).toEqual(withClone.files.map((f) => f.path));
    expect(without.files.length).toBeGreaterThan(0);
    expect(gateBeforeCall(without as never)).toEqual(gateBeforeCall(withClone as never));
  });

  it('a failing DB read rejects instead of returning an empty snapshot (CR-5)', async () => {
    await runFullIndex(container(), repo, { repoId });
    vi.spyOn(RepoIntelRepository.prototype, 'getRepoFacts').mockRejectedValue(new Error('connection reset'));
    await expect(new RepoIntelService(container()).getTourSnapshot(repoId)).rejects.toThrow('connection reset');
  });
});
