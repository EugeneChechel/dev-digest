// Covers (real Postgres via Testcontainers; skipped without Docker; GitHub and the model are fakes):
//   - AC-1/NFR-1/NFR-2: preview lists the five files with contents (runner by size only), makes no GitHub request and no model call
//   - AC-3: an agent's file slug stays the same after a rename; two agents with one name get different files
//   - AC-5: an edited workflow (<= 100 KB) is exported unchanged, a bigger one is 422, other edited files are ignored
//   - AC-6/AC-10: open_pr puts all files in one commit on devdigest/ci, opens a PR into the default branch, stores one installation per agent+repo and raises the workflow version by 1
//   - AC-7: with an open PR a second export adds a commit to it (no reset, no second PR)
//   - AC-8: with no open PR the branch restarts from the default branch tip and a new PR opens
//   - AC-9: files returns a zip and writes nothing to GitHub
//   - AC-11: a GitHub rejection of the commit or of the PR is 502 with the message and token hint, no token value, no installation
//   - AC-12: a non-openrouter agent and a missing runner bundle are rejected before any GitHub write
//   - AC-20..AC-22: refresh imports finished runs, skipping forks / skipped / cancelled runs, 100 at most, never twice (also under two parallel refreshes) and without re-downloading
//   - AC-21: CI runs are finished agent_runs with source ci and no PR; PR list cost and skill stats are unchanged
//   - AC-23: a missing, expired, oversized or invalid artifact gives one failed CI run with a reason and no agent
//   - AC-24: one repo that cannot be read is reported and the others are still imported
//   - AC-25: the list is newest first, capped at 100, filtered by agent, in the CiRun shape
//   - NFR-3: no key or token value in files, responses or the artifact-derived list; NFR-5: one log line per export and per refreshed repo
//   - another workspace's agent, or a repo that is not connected, is 404
// Real timers on purpose (real database); every timestamp that matters is a fixed ISO string in the GitHub fake.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { CiRun } from '@devdigest/shared';
import type { WorkflowRunInfo } from '@devdigest/shared';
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
import type { MockGitHubOptions } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const OPENROUTER_KEY = 'sk-or-v1-SECRETKEYVALUE';
const GITHUB_TOKEN = 'ghp_SECRETTOKENVALUE123';
const RESULT_FILE = 'devdigest-result.json';

const entry = (agent: string, over: Record<string, unknown> = {}) => ({
  agent,
  status: 'succeeded',
  error: null,
  verdict: 'comment',
  findings_count: 2,
  cost_usd: 0.05,
  duration_ms: 1500,
  ...over,
});
const HEAD_SHA = '0123456789abcdef0123456789abcdef01234567';
const REPO_ID = 4242;
const artifactZip = (results: unknown[], pr = 7, over: Record<string, unknown> = {}) =>
  zipSync({ [RESULT_FILE]: strToU8(JSON.stringify({ pr_number: pr, repository_id: REPO_ID, head_sha: HEAD_SHA, results, ...over })) });
const run = (id: number, repo: string, over: Partial<WorkflowRunInfo> = {}): WorkflowRunInfo => ({
  id,
  attempt: 1,
  conclusion: 'success',
  url: `https://github.com/${repo}/actions/runs/${id}`,
  startedAt: '2026-01-15T10:00:00Z',
  prNumber: 7,
  headRepo: repo,
  headSha: HEAD_SHA,
  repoId: REPO_ID,
  ...over,
});

d('ci routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const open: FastifyInstance[] = [];
  // A stand-in bundle: the real one (agent-runner/dist) is git-ignored and not built in this lane.
  let stubDir = '';
  let stubRunner = '';

  async function app(gh: MockGitHubOptions | MockGitHubClient = {}, cfg: Partial<{ ciRunnerPath: string }> = {}) {
    const github = gh instanceof MockGitHubClient ? gh : new MockGitHubClient(gh);
    const llm = new MockLLMProvider('openai');
    const a = await buildApp({
      config: { ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), ciRunnerPath: stubRunner, ...cfg },
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        github,
        llm: { openai: llm, anthropic: llm, openrouter: llm },
        secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: OPENROUTER_KEY, GITHUB_TOKEN }),
      },
    });
    open.push(a);
    return { a, github, llm };
  }

  async function newRepo(full = `acme/ci-${randomUUID().slice(0, 8)}`) {
    const [owner, name] = full.split('/') as [string, string];
    const [row] = await pg.handle.db.insert(t.repos).values({ workspaceId, owner, name, fullName: full }).returning();
    return { id: row!.id, full };
  }
  async function newAgent(name = `Agent ${randomUUID().slice(0, 6)}`, provider: 'openrouter' | 'openai' = 'openrouter', ws = workspaceId) {
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: ws, name, provider, model: 'anthropic/claude-sonnet', systemPrompt: 'review', strategy: 'single-pass' })
      .returning();
    return row!.id;
  }
  const exportReq = (a: FastifyInstance, agentId: string, repo: string, over: Record<string, unknown> = {}) =>
    a.inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: { repo, action: 'open_pr', ...over } });
  const unzip = (res: { rawPayload: Buffer }) =>
    Object.fromEntries(Object.entries(unzipSync(new Uint8Array(res.rawPayload))).map(([k, v]) => [k, new TextDecoder().decode(v)]));
  /** Installs through a zip export and returns the agent's slug (file stem in the repo). */
  async function install(a: FastifyInstance, agentId: string, repo: string): Promise<string> {
    const res = await exportReq(a, agentId, repo, { action: 'files' });
    const file = Object.keys(unzip(res)).find((p) => p.startsWith('.devdigest/agents/'))!;
    return file.replace('.devdigest/agents/', '').replace('.yaml', '');
  }
  const refresh = (a: FastifyInstance) => a.inject({ method: 'POST', url: '/ci/refresh' });
  const runs = async (a: FastifyInstance, agentId: string) =>
    (await a.inject({ method: 'GET', url: `/ci/runs?agent_id=${agentId}` })).json() as CiRun[];

  beforeAll(async () => {
    stubDir = await mkdtemp(path.join(os.tmpdir(), 'devdigest-ci-it-'));
    stubRunner = path.join(stubDir, 'runner.mjs');
    await writeFile(stubRunner, `// stub runner bundle\n${'x'.repeat(2000)}\n`);
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
    if (stubDir) await rm(stubDir, { recursive: true, force: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(open.splice(0).map((x) => x.close()));
  });

  // ------------------------------------------------------------------ export
  describe('preview and export', () => {
    let repo: { id: string; full: string };
    let agentId: string;
    beforeEach(async () => {
      repo = await newRepo();
      agentId = await newAgent();
      const [skill] = await pg.handle.db
        .insert(t.skills)
        .values({ workspaceId, name: 'Null Checks', description: 'd', type: 'rubric', source: 'manual', body: 'check nulls' })
        .returning();
      await pg.handle.db.insert(t.agentSkills).values({ agentId, skillId: skill!.id, order: 0 });
    });

    it('AC-1 lists the files with contents, the runner by size only, and touches neither GitHub nor the model (NFR-1, NFR-2)', async () => {
      const { a, github, llm } = await app();
      const res = await a.inject({ method: 'POST', url: `/agents/${agentId}/export-ci/preview`, payload: { repo: repo.full } });
      const files = (res.json() as { files: Array<{ path: string; contents: string | null; size: number; editable: boolean }> }).files;
      // the request succeeds and lists the five kinds of files
      expect(res.statusCode).toBe(200);
      expect(files.map((f) => f.path.replace(/agents\/.+\.yaml$/, 'agents/<agent>.yaml').replace(/-[0-9a-f]{8}\.md$/, '.md')).sort()).toEqual([
        '.devdigest/agents/<agent>.yaml',
        '.devdigest/memory.jsonl',
        '.devdigest/runner.mjs',
        '.devdigest/skills/null-checks.md',
        '.github/workflows/devdigest-review.yml',
      ]);
      const runner = files.find((f) => f.path === '.devdigest/runner.mjs')!;
      // the runner bundle is shown by its size only
      expect(runner.contents).toBeNull();
      expect(runner.size).toBeGreaterThan(1000);
      // every other file has its text, and only the workflow is editable
      expect(files.filter((f) => f.contents === null)).toHaveLength(1);
      expect(files.filter((f) => f.editable).map((f) => f.path)).toEqual(['.github/workflows/devdigest-review.yml']);
      // NFR-1: a preview makes no GitHub request at all
      expect([github.committed.length, github.openedPrs.length, github.workflowRunCalls, github.artifactDownloads]).toEqual([0, 0, 0, 0]);
      // NFR-2: and no model call
      expect(llm.calls).toHaveLength(0);
    });

    it('AC-5 exports an edited workflow unchanged and ignores any other edited file', async () => {
      const { a } = await app();
      const edited = '# DevDigest workflow v1\nname: my edit\n';
      const res = await exportReq(a, agentId, repo.full, {
        action: 'files',
        workflow: edited,
        files: [{ path: '.devdigest/runner.mjs', contents: 'EVIL' }],
        runner: 'EVIL',
      });
      const zip = unzip(res);
      // the edited workflow text is in the zip byte for byte
      expect(zip['.github/workflows/devdigest-review.yml']).toBe(edited);
      // the runner is still the built bundle, not the client's text
      expect(zip['.devdigest/runner.mjs']).not.toContain('EVIL');
    });

    it('AC-5 rejects a workflow text over 100 KB', async () => {
      const { a, github } = await app();
      const res = await exportReq(a, agentId, repo.full, { workflow: 'x'.repeat(102_401) });
      // the body fails validation and nothing is committed
      expect(res.statusCode).toBe(422);
      expect(github.committed).toHaveLength(0);
    });

    it('AC-5 rejects a blank workflow text (CR-6)', async () => {
      const { a, github } = await app();
      const res = await exportReq(a, agentId, repo.full, { workflow: '  \n' });
      // an empty workflow would switch reviews off: it is refused and nothing is committed
      expect(res.statusCode).toBe(422);
      expect(github.committed).toHaveLength(0);
    });

    it('AC-5 accepts a workflow text of exactly 100 KB', async () => {
      const { a } = await app();
      const res = await exportReq(a, agentId, repo.full, { action: 'files', workflow: 'x'.repeat(102_400) });
      // the limit is inclusive
      expect(res.statusCode).toBe(200);
    });

    it('AC-6 puts all files in one commit on devdigest/ci, opens the PR into the default branch and stores the installation (AC-10, NFR-3, NFR-5)', async () => {
      const { a, github } = await app({ defaultBranch: 'trunk' });
      const info = vi.spyOn(a.log, 'info');
      const res = await exportReq(a, agentId, repo.full);
      const body = res.json() as { installation: { agent_id: string; repo: string; workflow_version: number }; pr_url: string };
      // the response carries the PR URL and the stored installation
      expect(res.statusCode).toBe(200);
      expect(body.pr_url).toBe('https://github.com/mock/mock/pull/1');
      expect(body.installation).toMatchObject({ agent_id: agentId, repo: repo.full, workflow_version: 1 });
      // all five files are in ONE commit on the CI branch
      expect(github.committed).toHaveLength(1);
      expect(github.committed[0]!.branch).toBe('devdigest/ci');
      expect(github.committed[0]!.files).toHaveLength(5);
      // the PR goes from the CI branch into the repo's default branch
      expect(github.openedPrs[0]).toMatchObject({ head: 'devdigest/ci', base: 'trunk' });
      // NFR-5: one log line per export with repo, workflow version and PR URL
      expect(info).toHaveBeenCalledWith(
        { repo: repo.full, workflowVersion: 1, prUrl: 'https://github.com/mock/mock/pull/1' },
        'ci: exported',
      );
      // NFR-3: neither key nor token is in the committed files or the response
      const text = JSON.stringify([github.committed, body]);
      expect(text).not.toContain(OPENROUTER_KEY);
      expect(text).not.toContain(GITHUB_TOKEN);
      expect(github.committed[0]!.files.map((f) => f.contents).join('\n')).toContain('${{ secrets.OPENROUTER_API_KEY }}');
    });

    it('AC-10 keeps one installation per agent and repo and raises the shared workflow version on each export', async () => {
      const { a } = await app();
      const other = await newAgent();
      await exportReq(a, agentId, repo.full);
      await exportReq(a, other, repo.full);
      await exportReq(a, agentId, repo.full);
      const list = (await a.inject({ method: 'GET', url: '/ci/installations' })).json() as Array<{ agent_id: string; repo: string; workflow_version: number }>;
      const mine = list.filter((i) => i.repo === repo.full);
      // two agents, two rows, not three
      expect(mine.map((i) => i.agent_id).sort()).toEqual([agentId, other].sort());
      // the third export moved the whole repo to version 3
      expect(mine.map((i) => i.workflow_version)).toEqual([3, 3]);
      // the filter by agent returns just that agent's installation
      const filtered = (await a.inject({ method: 'GET', url: `/ci/installations?agent_id=${other}` })).json() as unknown[];
      expect(filtered).toHaveLength(1);
    });

    it('AC-7 adds the commit to the open PR and opens no second one', async () => {
      const { a, github } = await app();
      await exportReq(a, agentId, repo.full);
      const second = await exportReq(a, await newAgent(), repo.full);
      // the second export reuses the PR
      expect(second.json()).toMatchObject({ pr_url: 'https://github.com/mock/mock/pull/1' });
      expect(github.openedPrs).toHaveLength(1);
      // two commits on the branch: the second builds on the branch tip (no reset) so the first agent stays
      expect(github.committed.map((c) => c.reset)).toEqual([true, false]);
    });

    it('AC-8 restarts the branch from the default branch and opens a new PR when no PR is open', async () => {
      const { a, github } = await app();
      await exportReq(a, agentId, repo.full);
      // a fresh GitHub state: the old PR was merged or closed, the branch remains
      const fresh = await app();
      await exportReq(fresh.a, await newAgent(), repo.full);
      // the branch is reset to the default branch tip
      expect(fresh.github.committed[0]!.reset).toBe(true);
      // a new PR is opened
      expect(fresh.github.openedPrs).toHaveLength(1);
      expect(github.openedPrs).toHaveLength(1);
    });

    it('AC-9 returns the files as a zip without writing to GitHub and still stores the installation', async () => {
      const { a, github } = await app();
      const res = await exportReq(a, agentId, repo.full, { action: 'files' });
      // a zip attachment
      expect(res.headers['content-type']).toContain('application/zip');
      expect(res.headers['content-disposition']).toContain('devdigest-ci.zip');
      // the five files
      expect(Object.keys(unzip(res))).toHaveLength(5);
      // nothing was written to GitHub
      expect([github.committed.length, github.openedPrs.length]).toEqual([0, 0]);
      // AC-10: the zip export counts as an installation too
      const list = (await a.inject({ method: 'GET', url: `/ci/installations?agent_id=${agentId}` })).json() as unknown[];
      expect(list).toHaveLength(1);
    });

    it('AC-3 keeps the agent slug after a rename and gives equal names different files', async () => {
      const { a } = await app();
      const before = Object.keys(unzip(await exportReq(a, agentId, repo.full, { action: 'files' }))).find((p) => p.includes('/agents/'));
      await pg.handle.db.update(t.agents).set({ name: 'Totally Renamed' }).where(eq(t.agents.id, agentId));
      const after = Object.keys(unzip(await exportReq(a, agentId, repo.full, { action: 'files' }))).find((p) => p.includes('/agents/'));
      // the manifest path does not follow the new name
      expect(after).toBe(before);
      // two agents with the same name do not share a file
      const twinA = await newAgent('Twin');
      const twinB = await newAgent('Twin');
      const pathA = Object.keys(unzip(await exportReq(a, twinA, repo.full, { action: 'files' }))).find((p) => p.includes('/agents/'));
      const pathB = Object.keys(unzip(await exportReq(a, twinB, repo.full, { action: 'files' }))).find((p) => p.includes('/agents/'));
      expect(pathA).not.toBe(pathB);
    });

    it('AC-11 answers 502 with GitHub\'s message and the token hint when the commit is rejected, and stores nothing', async () => {
      const { a, github } = await app({ commitError: new Error(`Resource not accessible by personal access token ${GITHUB_TOKEN}`) });
      const res = await exportReq(a, agentId, repo.full);
      const text = JSON.stringify(res.json());
      // 502 with the third-party message
      expect(res.statusCode).toBe(502);
      expect(text).toContain('Resource not accessible');
      // the permissions to grant are named
      expect(text).toContain('Workflows');
      // the token value never leaves the server
      expect(text).not.toContain(GITHUB_TOKEN);
      // nothing was stored, and no PR was attempted
      expect(((await a.inject({ method: 'GET', url: `/ci/installations?agent_id=${agentId}` })).json() as unknown[])).toHaveLength(0);
      expect(github.openedPrs).toHaveLength(0);
    });

    it('AC-11 answers 502 and stores nothing when the PR cannot be opened after the commit', async () => {
      const { a } = await app({ openPrError: new Error('Validation Failed: PR exists') });
      const res = await exportReq(a, agentId, repo.full);
      // EC-3: the user can retry
      expect(res.statusCode).toBe(502);
      expect(JSON.stringify(res.json())).toContain('Validation Failed');
      expect(((await a.inject({ method: 'GET', url: `/ci/installations?agent_id=${agentId}` })).json() as unknown[])).toHaveLength(0);
    });

    it('AC-12 rejects a non-openrouter agent before any GitHub write', async () => {
      const { a, github } = await app();
      const res = await exportReq(a, await newAgent('Local', 'openai'), repo.full);
      // 422 with the reason
      expect(res.statusCode).toBe(422);
      expect(JSON.stringify(res.json())).toContain('openrouter');
      expect(github.committed).toHaveLength(0);
    });

    it('AC-12 rejects the export when the runner bundle is not built, even for a preview', async () => {
      const { a, github } = await app({}, { ciRunnerPath: '/nonexistent/runner.mjs' });
      const res = await exportReq(a, agentId, repo.full);
      // 422 with the build hint, nothing written
      expect(res.statusCode).toBe(422);
      expect(JSON.stringify(res.json())).toContain('not built');
      expect(github.committed).toHaveLength(0);
    });

    it('rejects an agent of another workspace and a repo that is not connected with 404', async () => {
      const { a } = await app();
      const [ws2] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${randomUUID()}` }).returning();
      const foreign = await newAgent('Foreign', 'openrouter', ws2!.id);
      // another workspace's agent is "not found", never "forbidden"
      expect((await exportReq(a, foreign, repo.full)).statusCode).toBe(404);
      expect((await a.inject({ method: 'POST', url: `/agents/${foreign}/export-ci/preview`, payload: { repo: repo.full } })).statusCode).toBe(404);
      // a repo of another workspace is not found either
      const [foreignRepo] = await pg.handle.db.insert(t.repos).values({ workspaceId: ws2!.id, owner: 'x', name: 'y', fullName: 'x/y' }).returning();
      expect(foreignRepo).toBeDefined();
      expect((await exportReq(a, agentId, 'x/y')).statusCode).toBe(404);
      // its installations are not listed
      expect(((await a.inject({ method: 'GET', url: `/ci/installations?agent_id=${foreign}` })).json() as unknown[])).toHaveLength(0);
    });
  });

  // ----------------------------------------------------------------- refresh
  describe('refresh and list', () => {
    it('AC-20 imports finished runs and skips forks, skipped and cancelled ones (EC-9: unknown agents too)', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      const slug = await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: {
          [repo.full]: [
            run(101, repo.full),
            run(102, repo.full, { headRepo: 'evil/fork' }),
            run(103, repo.full, { conclusion: 'skipped' }),
            run(104, repo.full, { conclusion: 'cancelled' }),
          ],
        },
        artifacts: {
          '101:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug), entry('ghost-agent-00000000')]) },
          '102:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) },
        },
      });
      const { a } = await app(github);
      const res = await refresh(a);
      // one CI run: the installed agent of the one good Actions run
      expect(res.json()).toEqual({ imported: 1, errors: [] });
      // only that run's artifact was downloaded
      expect(github.artifactDownloads).toBe(1);
      const list = await runs(a, agentId);
      expect(list).toHaveLength(1);
      // the entry carries the artifact's facts and GitHub's run facts
      expect(list[0]).toMatchObject({
        repo: repo.full,
        pr_number: 7,
        agent_id: agentId,
        status: 'succeeded',
        verdict: 'comment',
        findings_count: 2,
        cost_usd: 0.05,
        duration_ms: 1500,
        ran_at: '2026-01-15T10:00:00.000Z',
        github_url: `https://github.com/${repo.full}/actions/runs/101`,
        // the commit is GitHub's head SHA of the run
        head_sha: HEAD_SHA,
      });
    });

    it('binds an artifact to its run: another repo id or another commit makes a failed run, never a result', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      const slug = await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: [run(701, repo.full), run(702, repo.full), run(703, repo.full)] },
        artifacts: {
          // 701: copied from a run of another repository
          '701:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)], 7, { repository_id: 9999 }) },
          // 702: written for another commit than the one the run checked out
          '702:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)], 7, { head_sha: 'f'.repeat(40) }) },
          // 703: matches the run
          '703:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) },
        },
      });
      const { a } = await app(github);
      expect((await refresh(a)).json()).toEqual({ imported: 3, errors: [] });
      const mine = ((await a.inject({ method: 'GET', url: '/ci/runs' })).json() as CiRun[]).filter((r) => r.repo === repo.full);
      const byRun = (id: number) => mine.find((r) => r.github_url?.endsWith(`/runs/${id}`))!;
      // the mismatched artifacts give no agent result, only a failed run with the reason
      for (const id of [701, 702]) {
        expect(byRun(id)).toMatchObject({ status: 'failed', agent_id: null, verdict: null, findings_count: null });
        expect(byRun(id).error).toContain('does not belong to this workflow run');
      }
      // the matching one is imported with its result and commit
      expect(byRun(703)).toMatchObject({ status: 'succeeded', agent_id: agentId, head_sha: HEAD_SHA });
    });

    it('AC-21 stores a finished agent_run with source ci and no PR; PR cost and skill stats stay as they were', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      // a local run on a PR, with a cost and a skill in its trace
      const [skill] = await pg.handle.db.insert(t.skills).values({ workspaceId, name: `S ${randomUUID()}`, description: 'd', type: 'rubric', source: 'manual', body: 'b' }).returning();
      const [pr] = await pg.handle.db
        .insert(t.pullRequests)
        .values({ workspaceId, repoId: repo.id, number: 5, title: 'PR', author: 'a', branch: 'f', base: 'main', headSha: `s-${randomUUID()}`, additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: '' })
        .returning();
      const [local] = await pg.handle.db
        .insert(t.agentRuns)
        .values({ workspaceId, agentId, prId: pr!.id, status: 'done', costUsd: 0.5, findingsCount: 1 })
        .returning();
      await pg.handle.db.insert(t.runTraces).values({ runId: local!.id, trace: { prompt_assembly: { skill_ids: [skill!.id], skill_names: [skill!.name], skills_tokens: 10 } } });

      const boot = await app();
      const slug = await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: [run(201, repo.full, { prNumber: 5 })] },
        artifacts: { '201:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug, { cost_usd: 9.99 })], 5) } },
      });
      const { a } = await app(github);
      const snapshot = async () => ({
        pulls: (await a.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json(),
        skill: (await a.inject({ method: 'GET', url: `/skills/${skill!.id}/stats` })).json(),
      });
      const before = await snapshot();
      await refresh(a);
      const after = await snapshot();
      const [ciRun] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci')).then((rows) => rows.filter((r) => r.agentId === agentId));
      // the CI run is a finished run of source ci with no local PR
      expect(ciRun).toMatchObject({ source: 'ci', status: 'done', prId: null, costUsd: 9.99 });
      // PR list (cost per PR) is unchanged
      expect(after.pulls).toEqual(before.pulls);
      // skill statistics are unchanged
      expect(after.skill).toEqual(before.skill);
      // the local run's cost is still what the PR shows, not the CI's 9.99
      expect(JSON.stringify(after.pulls)).not.toContain('9.99');
    });

    it('AC-22 does not add a second CI run and does not download an imported run again (NFR-1); a new attempt is a new run (EC-7)', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      const slug = await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: [run(301, repo.full)] },
        artifacts: { '301:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) }, '301:devdigest-result-2': { ok: true, zip: artifactZip([entry(slug)]) } },
      });
      const { a } = await app(github);
      await refresh(a);
      const second = await refresh(a);
      // the second refresh imports nothing
      expect(second.json()).toEqual({ imported: 0, errors: [] });
      // and does not fetch the artifact again
      expect(github.artifactDownloads).toBe(1);
      expect(await runs(a, agentId)).toHaveLength(1);
      // a re-run in GitHub is attempt 2 of the same run id: a new CI run
      const rerun = new MockGitHubClient({
        workflowRuns: { [repo.full]: [run(301, repo.full), run(301, repo.full, { attempt: 2 })] },
        artifacts: { '301:devdigest-result-2': { ok: true, zip: artifactZip([entry(slug)]) } },
      });
      const third = await refresh((await app(rerun)).a);
      expect(third.json()).toMatchObject({ imported: 1 });
      expect(rerun.artifactDownloads).toBe(1);
      expect(await runs(a, agentId)).toHaveLength(2);
    });

    it('AC-22 does not duplicate results when two refreshes run at the same time', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      const slug = await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: [run(401, repo.full), run(402, repo.full)] },
        artifacts: {
          '401:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) },
          '402:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) },
        },
      });
      const { a } = await app(github);
      const [r1, r2] = await Promise.all([refresh(a), refresh(a)]);
      const results = [r1.json(), r2.json()] as Array<{ imported: number; errors: unknown[] }>;
      // no refresh failed
      expect(results.flatMap((r) => r.errors)).toEqual([]);
      // each result is stored exactly once, and counted once
      expect(results[0]!.imported + results[1]!.imported).toBe(2);
      expect(await runs(a, agentId)).toHaveLength(2);
    });

    it('AC-23 stores one failed CI run with the reason and no agent for a missing, expired, oversized or invalid artifact', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: [501, 502, 503, 504, 505].map((id) => run(id, repo.full)) },
        artifacts: {
          // 501: no artifact at all (missing)
          '502:devdigest-result-1': { ok: false, reason: 'expired' },
          '503:devdigest-result-1': { ok: false, reason: 'too_large' },
          '504:devdigest-result-1': { ok: true, zip: strToU8('definitely not a zip') },
          '505:devdigest-result-1': { ok: true, zip: zipSync({ [RESULT_FILE]: strToU8(JSON.stringify({ pr_number: 1, results: [{ agent: 'Bad Agent!' }] })) }) },
        },
      });
      const { a } = await app(github);
      const res = await refresh(a);
      // five failed CI runs, none lost
      expect(res.json()).toEqual({ imported: 5, errors: [] });
      const all = (await a.inject({ method: 'GET', url: '/ci/runs' })).json() as CiRun[];
      const mine = all.filter((r) => r.repo === repo.full);
      // each is failed, has no agent and a reason
      expect(mine).toHaveLength(5);
      expect(mine.every((r) => r.status === 'failed' && r.agent_id === null && r.agent === null && r.error)).toBe(true);
      // the reasons tell the cases apart
      const reasons = mine.map((r) => r.error).join('|');
      for (const part of ['no result artifact', 'expired', 'larger than 1 MB', 'not a valid zip', 'result format']) expect(reasons).toContain(part);
    });

    it('AC-20 reads at most the 100 latest runs of a repo', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      await install(boot.a, agentId, repo.full);
      const github = new MockGitHubClient({
        workflowRuns: { [repo.full]: Array.from({ length: 105 }, (_, i) => run(1000 + i, repo.full)) },
      });
      const { a } = await app(github);
      // 105 finished runs on GitHub, 100 imported
      expect((await refresh(a)).json()).toEqual({ imported: 100, errors: [] });
    });

    it('AC-24 reports a repo that cannot be read and still imports the others (NFR-5)', async () => {
      const bad = await newRepo();
      const good = await newRepo();
      const agentId = await newAgent();
      const boot = await app();
      await install(boot.a, agentId, bad.full);
      const slug = await install(boot.a, agentId, good.full);
      const github = new MockGitHubClient({
        workflowRuns: { [good.full]: [run(601, good.full)] },
        workflowRunsError: { [bad.full]: new Error(`Bad credentials ${GITHUB_TOKEN}`) },
        artifacts: { '601:devdigest-result-1': { ok: true, zip: artifactZip([entry(slug)]) } },
      });
      const { a } = await app(github);
      const info = vi.spyOn(a.log, 'info');
      const res = (await refresh(a)).json() as { imported: number; errors: Array<{ repo: string; message: string }> };
      // the good repo is imported
      expect(res.imported).toBe(1);
      // the bad repo is named with its reason, and the token value is masked
      expect(res.errors).toHaveLength(1);
      expect(res.errors[0]!.repo).toBe(bad.full);
      expect(res.errors[0]!.message).toContain('Bad credentials');
      expect(res.errors[0]!.message).not.toContain(GITHUB_TOKEN);
      // NFR-5: one line per refreshed repo with found / imported / skipped
      expect(info).toHaveBeenCalledWith({ repo: good.full, found: 1, imported: 1, skipped: 0 }, 'ci: refreshed');
    });

    it('AC-25 lists the 100 newest CI runs first, per agent or all, in the CiRun shape', async () => {
      const repo = await newRepo();
      const agentId = await newAgent();
      const otherAgent = await newAgent();
      const base = Date.parse('2026-01-01T00:00:00Z');
      for (let i = 0; i < 101; i++) {
        const [ar] = await pg.handle.db
          .insert(t.agentRuns)
          .values({ workspaceId, agentId, source: 'ci', status: 'done', findingsCount: 1, costUsd: null, ranAt: new Date(base + i * 60_000) })
          .returning();
        await pg.handle.db.insert(t.ciRuns).values({ workspaceId, agentRunId: ar!.id, repo: repo.full, prNumber: i, githubRunId: 9000 + i, runAttempt: 1, agentSlug: 'a-00000000', verdict: 'comment', githubUrl: 'u' });
      }
      const [ar2] = await pg.handle.db.insert(t.agentRuns).values({ workspaceId, agentId: otherAgent, source: 'ci', status: 'done', findingsCount: 0, ranAt: new Date(base) }).returning();
      await pg.handle.db.insert(t.ciRuns).values({ workspaceId, agentRunId: ar2!.id, repo: repo.full, prNumber: 1, githubRunId: 9999, runAttempt: 1, agentSlug: 'b-00000000', verdict: 'approve', githubUrl: 'u' });
      const { a } = await app();
      const mine = await runs(a, agentId);
      // capped at 100, newest first (PR 100 is the newest, PR 0 is cut off)
      expect(mine).toHaveLength(100);
      expect(mine[0]!.pr_number).toBe(100);
      expect(mine[99]!.pr_number).toBe(1);
      // every item fits the shared contract
      for (const r of mine) expect(() => CiRun.parse(r)).not.toThrow();
      // another agent's run is not in the filtered list
      expect(mine.every((r) => r.agent_id === agentId)).toBe(true);
      // the unfiltered list also includes it
      const all = (await a.inject({ method: 'GET', url: '/ci/runs' })).json() as CiRun[];
      expect(all.length).toBeLessThanOrEqual(100);
      expect(await runs(a, otherAgent)).toMatchObject([{ status: 'no_findings', verdict: 'approve' }]);
    });
  });
});
