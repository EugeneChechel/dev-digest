/**
 * Conventions extractor routes against real Postgres (SPEC-19 AC-1…AC-18, AC-30, AC-31, AC-36…AC-61,
 * NFR-7): scan → decide → skill → agent → run trace, single-flight, reaper, 429, and the 0015 backfill.
 * Model, git and GitHub are mocks; only repo-intel's two reads are faked where a test needs an index SHA.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { ConventionCandidatesResponse, type Review } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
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
import { StructuredOutputError } from '../src/platform/structured.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000000';
const TSCONFIG = ['{', '  "compilerOptions": {', '    "strict": true,', '    "noUncheckedIndexedAccess": true,', '    "target": "ES2022"', '  }', '}'].join('\n');
const FILES = { 'tsconfig.json': TSCONFIG };
const DIFF = `diff --git a/src/limit.ts b/src/limit.ts
--- a/src/limit.ts
+++ b/src/limit.ts
@@ -1,2 +1,3 @@
 export function limit(n: number) {
+  if (n > 10) return 10;
   return n;`;
const APPROVE: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const proposal = (rule: string, snippet: string, confidence: number) => ({
  rule,
  category: 'TypeScript',
  evidence_path: 'tsconfig.json',
  evidence_snippet: snippet,
  confidence,
});
const OUTPUT = {
  candidates: [
    proposal('Enable strict mode', '"strict": true,', 0.9),
    proposal('Check indexed access', '"noUncheckedIndexedAccess": true,', 0.8),
    proposal('Target ES2022', '"target": "ES2022"', 0.7),
    proposal('Invented rule', '"nonexistent": 1', 0.95),
  ],
};

const config = (env: 'test' | 'development' = 'test') =>
  loadConfig({ ...process.env, NODE_ENV: env } as NodeJS.ProcessEnv);
const extractCalls = (llm: MockLLMProvider) =>
  llm.calls.filter((c) => c.method === 'completeStructured' && (c.req as { schemaName: string }).schemaName === 'ConventionExtraction');

d('conventions extractor (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;
  const indexSha = { value: 'a1b2c3d4' as string | undefined };

  const intel = {
    getIndexState: async (repoId: string) => ({ repoId, status: 'full', degraded: false, lastIndexedSha: indexSha.value }),
    getConventionSamples: async () => [] as string[],
  } as unknown as RepoIntel;

  const mkApp = (o: {
    llm?: MockLLMProvider;
    files?: Record<string, string>;
    env?: 'test' | 'development';
    secrets?: MockSecretsProvider;
    noClone?: boolean;
    llmMap?: Record<string, MockLLMProvider>;
    withIntel?: boolean;
  } = {}) => {
    const llm = o.llm ?? new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: OUTPUT, Review: APPROVE } });
    const git = new MockGitClient({ files: o.files ?? FILES, diff: DIFF });
    if (o.noClone) git.currentHead = async () => { throw new Error('ENOENT /abs/clone'); };
    return {
      llm,
      app: buildApp({
        config: config(o.env),
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git,
          github: new MockGitHubClient(),
          ...(o.withIntel === false ? {} : { repoIntel: intel }),
          llm: o.llmMap ?? { openai: llm, anthropic: llm, openrouter: llm },
          ...(o.secrets ? { secrets: o.secrets } : {}),
        },
      }),
    };
  };

  async function newRepo(name = `conv-${++seq}`) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return repo!.id;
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

  it('GET candidates on a never-scanned repo is 200 with scan null; unknown repo 404; foreign workspace 404; non-uuid 422', async () => {
    const repoId = await newRepo();
    const { app } = mkApp();
    const a = await app;
    const res = await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` });
    // empty state is a 200 the UI can render
    expect(res.statusCode).toBe(200);
    expect(ConventionCandidatesResponse.safeParse(res.json()).success).toBe(true);
    expect(res.json()).toMatchObject({ repo_id: repoId, full_name: expect.stringContaining('acme/'), scan: null, stale: false, candidates: [] });
    // unknown, foreign and malformed ids
    expect((await a.inject({ method: 'GET', url: `/repos/${UNKNOWN_UUID}/conventions/candidates` })).statusCode).toBe(404);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: other!.id, owner: 'x', name: 'foreign', fullName: 'x/foreign' })
      .returning();
    expect((await a.inject({ method: 'GET', url: `/repos/${foreign!.id}/conventions/candidates` })).statusCode).toBe(404);
    expect((await a.inject({ method: 'GET', url: '/repos/nope/conventions/candidates' })).statusCode).toBe(422);
    await a.close();
  });

  it('extract stores grounded pending candidates with one model request; a re-scan replaces pending but keeps accepted and rejected, and does not re-propose them', async () => {
    const repoId = await newRepo();
    const { app, llm } = mkApp();
    const a = await app;
    const first = await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // 200 with the contract shape, one request, the invented rule dropped by grounding
    expect(first.statusCode).toBe(200);
    expect(ConventionCandidatesResponse.safeParse(first.json()).success).toBe(true);
    expect(extractCalls(llm)).toHaveLength(1);
    const body = first.json();
    expect(body.scan).toMatchObject({ status: 'done', llm_calls: 1, proposed: 4, kept: 3, dropped: { snippet_not_found: 1 } });
    expect(body.candidates.map((c: { rule: string }) => c.rule)).toEqual(['Enable strict mode', 'Check indexed access', 'Target ES2022']);
    // evidence is the real file text with 1-based lines
    expect(body.candidates[0]).toMatchObject({ evidence_path: 'tsconfig.json', evidence_start_line: 3, evidence_end_line: 3, status: 'pending', accepted: false });
    // the index (a1b2c3d4) matches the clone head, so the result is not stale
    expect(body.stale).toBe(false);

    const [strict, indexed, target] = body.candidates;
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${strict.id}`, payload: { status: 'accepted' } });
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${indexed.id}`, payload: { status: 'rejected' } });

    // a re-scan whose answer repeats the decided rules and adds one new one
    const again = new MockLLMProvider('openai', {
      structuredBySchema: {
        ConventionExtraction: { candidates: [...OUTPUT.candidates.slice(0, 2), proposal('Fresh rule', '"target": "ES2022"', 0.5)].map((c) => ({ ...c })) },
      },
    });
    const a2 = await mkApp({ llm: again }).app;
    const second = (await a2.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json();
    // decided candidates survive, the old pending one (target) is replaced, known rules are duplicates
    const byRule = Object.fromEntries(second.candidates.map((c: { rule: string; status: string; id: string }) => [c.rule, c]));
    expect(Object.keys(byRule).sort()).toEqual(['Check indexed access', 'Enable strict mode', 'Fresh rule']);
    expect(byRule['Enable strict mode']).toMatchObject({ id: strict.id, status: 'accepted' });
    expect(byRule['Check indexed access']).toMatchObject({ id: indexed.id, status: 'rejected' });
    expect(byRule['Fresh rule'].status).toBe('pending');
    expect(second.candidates.some((c: { id: string }) => c.id === target.id)).toBe(false);
    expect(second.scan.dropped.duplicate).toBe(2);
    // the known rules went back to the model
    const sent = JSON.stringify(extractCalls(again)[0]!.req);
    expect(sent).toContain('Enable strict mode');
    expect(sent).toContain('Check indexed access');
    await a.close();
    await a2.close();
  });

  it('is stale when the index moved past the last scanned commit', async () => {
    const repoId = await newRepo();
    const a = await mkApp().app;
    await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    indexSha.value = 'ffffffff';
    const res = await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` });
    indexSha.value = 'a1b2c3d4';
    // the scan saw a1b2c3d4, the index is at ffffffff
    expect(res.json().stale).toBe(true);
    await a.close();
  });

  it('a failed scan records the failure and leaves the stored candidates untouched; the next scan may run', async () => {
    const repoId = await newRepo();
    const ok = await mkApp().app;
    const before = (await ok.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().candidates;

    const boom = new MockLLMProvider('openai', { structuredError: new Error('503') });
    const bad = mkApp({ llm: boom });
    const ba = await bad.app;
    const res = await ba.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // 502 with the model_failed code, one request
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('conventions_model_failed');
    expect(extractCalls(boom)).toHaveLength(1);
    const after = (await ba.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    // failed scan shown, candidates identical to before
    expect(after.scan).toMatchObject({ status: 'failed', error: 'conventions_model_failed', llm_calls: 1 });
    expect(after.candidates).toEqual(before);

    const badShape = mkApp({ llm: new MockLLMProvider('openai', { structuredError: new StructuredOutputError('x', '{') }) });
    const bs = await badShape.app;
    // a schema failure is its own code
    expect((await bs.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().error.code).toBe('conventions_model_output_invalid');
    await ok.close();
    await ba.close();
    await bs.close();
  });

  it('refuses before any model request: 400 no_api_key, 409 clone unavailable, 422 no samples', async () => {
    const repoId = await newRepo();
    const noKey = mkApp({ secrets: new MockSecretsProvider({}), llmMap: { anthropic: new MockLLMProvider('anthropic') } });
    const k = await noKey.app;
    const r1 = await k.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // the provider with the missing key is named
    expect(r1.statusCode).toBe(400);
    expect(r1.json().error).toMatchObject({ code: 'no_api_key' });

    const clone = mkApp({ noClone: true });
    const c = await clone.app;
    const r2 = await c.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // the absolute path of the adapter error never reaches the client
    expect(r2.statusCode).toBe(409);
    expect(r2.json().error.code).toBe('conventions_clone_unavailable');
    expect(r2.body).not.toContain('/abs/clone');

    const empty = mkApp({ files: {} });
    const e = await empty.app;
    const r3 = await e.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(r3.statusCode).toBe(422);
    expect(r3.json().error.code).toBe('conventions_no_samples');
    // none of the refusals called the model or left a scan row
    expect(extractCalls(clone.llm) .length + extractCalls(empty.llm).length).toBe(0);
    const rows = await pg.handle.db.select().from(t.conventionScans).where(eq(t.conventionScans.repoId, repoId));
    expect(rows).toHaveLength(0);
    await k.close();
    await c.close();
    await e.close();
  });

  it('single-flight: a second extract during a running scan is 409 conventions_scan_running with no second model request', async () => {
    const repoId = await newRepo();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: OUTPUT }, gate });
    const a = await mkApp({ llm: slow }).app;
    const first = a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // wait until the first request holds the claim
    for (let i = 0; i < 200 && extractCalls(slow).length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    const second = await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    const polled = (await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    release();
    const done = await first;
    // the second caller is refused, the GET shows the running scan, the first finishes normally
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('conventions_scan_running');
    expect(polled.scan.status).toBe('running');
    expect(done.statusCode).toBe(200);
    expect(extractCalls(slow)).toHaveLength(1);
    await a.close();
  });

  it('a decision made while the model runs survives the write: accepted is not duplicated, an undone rule does not vanish', async () => {
    const repoId = await newRepo();
    const first = await mkApp().app;
    const cands = (await first.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().candidates;
    const strict = cands.find((c: { rule: string }) => c.rule === 'Enable strict mode');
    const target = cands.find((c: { rule: string }) => c.rule === 'Target ES2022');
    const url = (id: string) => `/repos/${repoId}/conventions/candidates/${id}`;
    // 'target' is accepted before the second scan starts (the model is told it is known)
    await first.inject({ method: 'PATCH', url: url(target.id), payload: { status: 'accepted' } });
    await first.close();

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: OUTPUT }, gate });
    const a = await mkApp({ llm: slow }).app;
    const scan = a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    for (let i = 0; i < 200 && extractCalls(slow).length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    // while the model answers: accept one pending rule, undo the accepted one
    await a.inject({ method: 'PATCH', url: url(strict.id), payload: { status: 'accepted' } });
    await a.inject({ method: 'PATCH', url: url(target.id), payload: { status: 'pending' } });
    release();
    expect((await scan).statusCode).toBe(200);
    const list = ConventionCandidatesResponse.parse((await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json());
    const byRule = (rule: string) => list.candidates.filter((c) => c.rule === rule).map((c) => c.status);
    // accepted during the call: one row, no pending twin; undone during the call: still listed, pending
    expect(byRule('Enable strict mode')).toEqual(['accepted']);
    expect(byRule('Target ES2022')).toEqual(['pending']);
    await a.close();
  });

  it('a running scan older than 90 s is shown as failed scan_interrupted and a new scan may start (reaper, survives restart)', async () => {
    const repoId = await newRepo();
    const a = await mkApp().app; // build first: boot reaps nothing for scans, but keep the insert after buildApp
    await pg.handle.db.insert(t.conventionScans).values({ workspaceId, repoId, status: 'running', startedAt: new Date(Date.now() - 120_000) });
    const view = (await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    // the stuck row reads as interrupted
    expect(view.scan).toMatchObject({ status: 'failed', error: 'scan_interrupted' });
    const res = await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    // a new scan is not blocked, and the old row is closed in the database
    expect(res.statusCode).toBe(200);
    const rows = await pg.handle.db.select().from(t.conventionScans).where(eq(t.conventionScans.repoId, repoId));
    expect(rows.map((r) => r.status).sort()).toEqual(['done', 'failed']);
    await a.close();
  });

  it('PATCH and bulk: decide, undo, edit the rule (edited, status and skill kept), 404 for a foreign candidate, 422 for an empty body', async () => {
    const repoId = await newRepo();
    const other = await newRepo();
    const a = await mkApp().app;
    const cands = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().candidates;
    const url = (id: string, repo = repoId) => `/repos/${repo}/conventions/candidates/${id}`;

    const acc = await a.inject({ method: 'PATCH', url: url(cands[0].id), payload: { status: 'accepted' } });
    // accepted mirrors status
    expect(acc.json()).toMatchObject({ status: 'accepted', accepted: true });
    const edit = await a.inject({ method: 'PATCH', url: url(cands[0].id), payload: { rule: '  Strict is on  ' } });
    // edit trims, flags edited, keeps the decision
    expect(edit.json()).toMatchObject({ rule: 'Strict is on', edited: true, status: 'accepted' });
    expect((await a.inject({ method: 'PATCH', url: url(cands[0].id, other), payload: { status: 'rejected' } })).statusCode).toBe(404);
    expect((await a.inject({ method: 'PATCH', url: url(cands[0].id), payload: {} })).statusCode).toBe(422);

    const rej = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/candidates/bulk`, payload: { action: 'reject_pending' } })).json();
    // only the two pending ones are rejected, the accepted stays
    expect(rej.candidates.map((c: { status: string }) => c.status).sort()).toEqual(['accepted', 'rejected', 'rejected']);
    const reset = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/candidates/bulk`, payload: { action: 'reset_accepted' } })).json();
    // deselect returns accepted ones to pending; rejected stay rejected
    expect(reset.candidates.map((c: { status: string }) => c.status).sort()).toEqual(['pending', 'rejected', 'rejected']);
    const acceptAll = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/candidates/bulk`, payload: { action: 'accept_pending' } })).json();
    expect(acceptAll.candidates.filter((c: { status: string }) => c.status === 'accepted')).toHaveLength(1);
    await a.close();
  });

  it('skills from candidates: 201 extracted skill with evidence files and links; invalid ids 422 and nothing is created; move to another skill; deleting a skill clears the link', async () => {
    const repoId = await newRepo();
    const a = await mkApp().app;
    const cands = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().candidates;
    for (const c of cands.slice(0, 2)) await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${c.id}`, payload: { status: 'accepted' } });
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${cands[2].id}`, payload: { status: 'rejected' } });
    const post = (name: string, ids: string[], enabled = false) =>
      a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/skills`, payload: { name, description: `Use for ${name}.`, type: 'convention', body: `# ${name}\n- strict`, enabled, candidate_ids: ids } });
    const countSkills = async () => (await pg.handle.db.select().from(t.skills)).length;
    const skillsBefore = await countSkills();

    // a rejected candidate, an empty list and a stranger are all refused without side effects
    for (const ids of [[cands[0].id, cands[2].id], [], [UNKNOWN_UUID]]) {
      const bad = await post('bad-skill', ids);
      expect(bad.statusCode).toBe(422);
      expect(bad.json().error.code).toBe('conventions_invalid_candidates');
    }
    expect(await countSkills()).toBe(skillsBefore);

    const ok = await post('repo-conventions', [cands[0].id, cands[1].id]);
    const skill = ok.json();
    // the skill is extracted, disabled as requested, remembers its evidence files
    expect(ok.statusCode).toBe(201);
    expect(skill).toMatchObject({ source: 'extracted', enabled: false, name: 'repo-conventions', evidence_files: ['tsconfig.json'] });
    const view = (await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    const skillOf = (id: string) => view.candidates.find((c: { id: string }) => c.id === id).skill;
    // accepted ones point at the skill, the rejected one does not
    expect(skillOf(cands[0].id)).toEqual({ id: skill.id, name: 'repo-conventions' });
    expect(skillOf(cands[1].id)).toEqual({ id: skill.id, name: 'repo-conventions' });
    expect(skillOf(cands[2].id)).toBeNull();

    // moving one candidate into a second skill relinks it
    const second = (await post('second-skill', [cands[1].id])).json();
    const moved = (await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    expect(moved.candidates.find((c: { id: string }) => c.id === cands[1].id).skill.id).toBe(second.id);

    // deleting a skill leaves the candidate accepted with skill null
    await a.inject({ method: 'DELETE', url: `/skills/${second.id}` });
    const after = (await a.inject({ method: 'GET', url: `/repos/${repoId}/conventions/candidates` })).json();
    expect(after.candidates.find((c: { id: string }) => c.id === cands[1].id)).toMatchObject({ status: 'accepted', skill: null });
    await a.close();
  });

  it('whole journey: scan → accept / reject → skill from the accepted → link to an agent → the review run uses the skill', async () => {
    const repoId = await newRepo('journey');
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: OUTPUT, Review: APPROVE } });
    const a = await mkApp({ llm }).app;
    const cands = (await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).json().candidates;
    const [strict, indexed, target] = cands as { id: string; rule: string }[];
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${strict!.id}`, payload: { status: 'accepted' } });
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${indexed!.id}`, payload: { status: 'accepted' } });
    await a.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/candidates/${target!.id}`, payload: { status: 'rejected' } });

    const body = `# journey-skill\n- ${strict!.rule}\n- ${indexed!.rule}`;
    const created = await a.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { name: 'journey-skill', description: 'Use when reviewing TypeScript config.', type: 'convention', body, enabled: true, candidate_ids: [strict!.id, indexed!.id] },
    });
    expect(created.statusCode).toBe(201);
    const skill = created.json();
    // the rejected candidate cannot ride along
    const sneaky = await a.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skills`,
      payload: { name: 'sneaky-skill', description: 'd', type: 'convention', body, enabled: true, candidate_ids: [strict!.id, target!.id] },
    });
    expect(sneaky.statusCode).toBe(422);

    // the skill shows in the skills list as extracted
    const list = (await a.inject({ method: 'GET', url: '/skills' })).json() as { id: string; source: string }[];
    expect(list.find((s) => s.id === skill.id)).toMatchObject({ source: 'extracted' });

    const agent = (await a.inject({ method: 'POST', url: '/agents', payload: { name: 'Journey Agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'review config' } })).json();
    const link = await a.inject({ method: 'POST', url: `/agents/${agent.id}/skills`, payload: { skill_ids: [skill.id] } });
    expect(link.statusCode).toBeLessThan(300);

    const db = pg.handle.db;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ workspaceId, repoId, number: 11, title: 'Clamp', author: 'a', branch: 'b', base: 'main', headSha: 'abc', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review' })
      .returning();
    await db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/limit.ts', additions: 1, deletions: 0, patch: DIFF });
    const run = await a.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
    expect(run.statusCode).toBe(200);
    const runId = run.json().runs[0].run_id;
    await waitForPrRuns(db, pr!.id, { expected: 1 });

    const trace = (await a.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    // the skill from the accepted candidates is in the run: name, id, and the `## Skills / rules` block with its body
    expect(trace.prompt_assembly.skill_names).toEqual(['journey-skill']);
    expect(trace.prompt_assembly.skill_ids).toEqual([skill.id]);
    expect(trace.prompt_assembly.skills).toContain(strict!.rule);
    // the rejected rule is nowhere in what the model received
    const review = llm.calls.find((c) => c.method === 'completeStructured' && (c.req as { schemaName?: string }).schemaName === 'Review')!;
    const sent = JSON.stringify(review.req);
    expect(sent).toContain('## Skills / rules');
    expect(sent).toContain(indexed!.rule);
    expect(sent).not.toContain(target!.rule);
    await a.close();
  });

  it('POST extract is capped at 10 per minute (rate limit is on outside NODE_ENV=test)', async () => {
    const repoId = await newRepo();
    // a cheap refusal (no samples) still counts against the cap
    const a = await mkApp({ env: 'development', files: {} }).app;
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await a.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })).statusCode);
    // ten answered, the eleventh is throttled
    expect(codes.slice(0, 10).every((c) => c === 422)).toBe(true);
    expect(codes[10]).toBe(429);
    await a.close();
  });
});

d('migration 0015 backfill', () => {
  let pg: PgFixture;
  let dir: string;
  beforeAll(async () => {
    pg = await startPg();
    dir = mkdtempSync(join(tmpdir(), 'mig-'));
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await pg?.stop();
  });

  it('accepted=true rows become status accepted, the others pending, and the accepted column is gone', async () => {
    // a copy of the migrations up to 0014, applied to a scratch database
    const src = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
    cpSync(src, dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] };
    const full = { ...journal, entries: [...journal.entries] };
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 14) }));

    const admin = postgres(pg.url, { max: 1 });
    await admin.unsafe('CREATE DATABASE backfill');
    await admin.end();
    const url = pg.url.replace(/\/[^/?]+(\?|$)/, '/backfill$1');
    const sql = postgres(url, { max: 1 });
    try {
      await sql`CREATE EXTENSION IF NOT EXISTS vector`;
      await migrate(drizzle(sql), { migrationsFolder: dir });
      const [ws] = await sql`INSERT INTO workspaces (name) VALUES ('w') RETURNING id`;
      const [repo] = await sql`INSERT INTO repos (workspace_id, owner, name, full_name) VALUES (${ws!.id}, 'a', 'b', 'a/b') RETURNING id`;
      await sql`INSERT INTO conventions (workspace_id, repo_id, rule, accepted) VALUES (${ws!.id}, ${repo!.id}, 'yes', true), (${ws!.id}, ${repo!.id}, 'no', false)`;

      writeFileSync(journalPath, JSON.stringify(full));
      await migrate(drizzle(sql), { migrationsFolder: dir });

      const rows = await sql`SELECT rule, status FROM conventions ORDER BY rule`;
      // the old boolean decided the new state
      expect(rows.map((r) => [r.rule, r.status])).toEqual([['no', 'pending'], ['yes', 'accepted']]);
      const cols = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'conventions'`;
      expect(cols.map((c) => c.column_name)).not.toContain('accepted');
    } finally {
      await sql.end();
    }
  }, 120_000);
});
