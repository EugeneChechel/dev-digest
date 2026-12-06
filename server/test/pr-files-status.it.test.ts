/**
 * T14 — `pr_files.status` round trip (SPEC-17 AC-50, plan P-7): replaceDetail stores the GitHub
 * status, listFiles returns it, a row without a status (synced before migration 0014) is `null`,
 * and GET /pulls/:id exposes `files[].status`.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { PullsRepository } from '../src/modules/pulls/repository.js';
import { MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('pr_files.status (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'status-api', fullName: 'acme/status-api' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id, repoId: repo!.id, number: 7, title: 'T', author: 'a', branch: 'f', base: 'main',
        headSha: 'abc', additions: 0, deletions: 0, filesCount: 0, status: 'needs_review', body: '',
      })
      .returning();
    prId = pr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('replaceDetail stores the status and listFiles returns it; a row inserted without one reads as null', async () => {
    const gh = new MockGitHubClient();
    const detail = await gh.getPullRequest({ owner: 'acme', name: 'status-api' }, 7);
    const repo = new PullsRepository(pg.handle.db);
    await repo.replaceDetail(prId, {
      ...detail,
      files: [
        { path: 'src/new.ts', additions: 3, deletions: 0, patch: null, status: 'added' },
        { path: 'src/moved.ts', additions: 0, deletions: 0, patch: null, status: 'renamed' },
        { path: 'src/unknown.ts', additions: 1, deletions: 1, patch: null },
      ],
    });
    // A row as it existed before migration 0014: the column is simply unset.
    await pg.handle.db.insert(t.prFiles).values({ prId, path: 'src/legacy.ts', additions: 1, deletions: 0, patch: null });

    const byPath = Object.fromEntries((await repo.listFiles(prId)).map((f) => [f.path, f.status]));
    expect(byPath).toEqual({
      'src/new.ts': 'added',
      'src/moved.ts': 'renamed',
      'src/unknown.ts': null,
      'src/legacy.ts': null,
    });
  });

  it('GET /pulls/:id returns files[].status, from GitHub live and from the stored rows when GitHub is unavailable', async () => {
    const gh = new MockGitHubClient({
      detail: { files: [{ path: 'src/a.ts', additions: 2, deletions: 0, patch: null, status: 'renamed' }] },
    });
    const a = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), github: gh },
    });
    const live = await a.inject({ method: 'GET', url: `/pulls/${prId}` });
    expect(live.statusCode).toBe(200);
    expect(live.json().files).toEqual([expect.objectContaining({ path: 'src/a.ts', status: 'renamed' })]);

    vi.spyOn(gh, 'getPullRequest').mockRejectedValue(new Error('offline'));
    const stored = await a.inject({ method: 'GET', url: `/pulls/${prId}` });
    expect(stored.statusCode).toBe(200);
    expect(stored.json().files).toEqual([expect.objectContaining({ path: 'src/a.ts', status: 'renamed' })]);
    await a.close();
  });
});
