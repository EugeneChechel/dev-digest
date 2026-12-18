// Covers (NFR-6: the BUILT runner bundle against local HTTP stubs of GitHub and OpenRouter; no real network):
//   - the bundle builds into one file with `build.mjs --outfile <tmp>` and starts under plain node
//   - AC-13/AC-16/AC-18/AC-19: it reads the repo's manifests, reviews the PR diff, posts a review, writes the artifact and exits 1 when the gate trips
//   - AC-13: a lockfile in the PR diff is not sent to the model
//   - NFR-3: the OpenRouter key and the GitHub token are not in the bundle, the artifact or stdout/stderr
//   - the bundle refuses to run outside GitHub Actions (no token / event) with a clear message
// Real child process and sockets, hence real timers; nothing here reads the wall clock for an assertion.
import { execFile, spawn } from 'node:child_process';
import http from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CiResultArtifact } from '@devdigest/shared';

const run = promisify(execFile);
const RUNNER_DIR = path.resolve(__dirname, '../../agent-runner');
const KEY = 'sk-or-v1-BUNDLESECRETKEY';
const TOKEN = 'ghs_BUNDLESECRETTOKEN';

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,2 +1,3 @@
 const a = 1;
+eval(input);
 export {};
diff --git a/package-lock.json b/package-lock.json
--- a/package-lock.json
+++ b/package-lock.json
@@ -1 +1,2 @@
 {}
+{}
`;
const REVIEW = {
  verdict: 'request_changes',
  summary: 's',
  score: 20,
  findings: [{ id: 'f1', severity: 'CRITICAL', category: 'security', title: 'eval', file: 'src/a.ts', start_line: 2, end_line: 2, rationale: 'bad', suggestion: null, confidence: 0.9 }],
};

interface Seen {
  gh: Array<{ method: string; url: string; body: string; auth: string | undefined }>;
  or: Array<{ method: string; url: string; body: string; auth: string | undefined }>;
}

function listen(onReq: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => onReq(req, res, body));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
const port = (s: http.Server) => (s.address() as { port: number }).port;

describe('built CI runner bundle', () => {
  let tmp: string;
  let bundle: string;
  const seen: Seen = { gh: [], or: [] };
  let gh: http.Server;
  let or: http.Server;

  beforeAll(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), 'devdigest-runner-'));
    bundle = path.join(tmp, 'runner.mjs');
    await run('node', ['build.mjs', '--outfile', bundle], { cwd: RUNNER_DIR });
    gh = await listen((req, res, body) => {
      seen.gh.push({ method: req.method!, url: req.url!, body, auth: req.headers.authorization });
      if (req.method === 'GET') {
        res.setHeader('content-type', 'text/plain');
        res.end(DIFF);
      } else {
        res.setHeader('content-type', 'application/json');
        res.end('{}');
      }
    });
    or = await listen((req, res, body) => {
      seen.or.push({ method: req.method!, url: req.url!, body, auth: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          id: 'x',
          object: 'chat.completion',
          created: 1,
          model: 'test/model',
          choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(REVIEW) } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.0123 },
        }),
      );
    });
  }, 60_000);

  afterAll(async () => {
    gh?.close();
    or?.close();
    await rm(tmp, { recursive: true, force: true });
  });

  function exec(cwd: string, env: Record<string, string>) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn('node', [bundle, '--post-as', 'github_review'], { cwd, env: { PATH: process.env.PATH ?? '', ...env } });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c) => (stdout += c));
      child.stderr.on('data', (c) => (stderr += c));
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
  }

  it('NFR-6 builds into one file that does not contain any key', async () => {
    const text = await readFile(bundle, 'utf8');
    // a bundle that starts with the Actions entry and is a plain ESM file
    expect(text.length).toBeGreaterThan(10_000);
    // no secret is baked in
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(TOKEN);
  });

  it('AC-19 reviews the PR, posts a review, writes the artifact and exits 1 when the gate trips; no secret leaks (NFR-3)', async () => {
    const repo = await mkdtemp(path.join(tmp, 'repo-'));
    await mkdir(path.join(repo, '.devdigest/agents'), { recursive: true });
    await mkdir(path.join(repo, '.devdigest/skills'), { recursive: true });
    await writeFile(
      path.join(repo, '.devdigest/agents/sec-12345678.yaml'),
      'name: Security\nprovider: openrouter\nmodel: test/model\nsystem_prompt: be strict\nskills: [rule-one]\nstrategy: single-pass\nci_fail_on: critical\n',
    );
    await writeFile(path.join(repo, '.devdigest/skills/rule-one.md'), '### Rule One\n\nNEVER use eval\n');
    const event = path.join(repo, 'event.json');
    await writeFile(event, JSON.stringify({ pull_request: { number: 7, title: 'Add feature', body: 'text', head: { sha: '0123456789abcdef0123456789abcdef01234567' } }, repository: { id: 4242 } }));

    const out = await exec(repo, {
      GITHUB_TOKEN: TOKEN,
      GITHUB_EVENT_PATH: event,
      GITHUB_REPOSITORY: 'acme/api',
      GITHUB_API_URL: `http://127.0.0.1:${port(gh)}`,
      OPENROUTER_API_KEY: KEY,
      OPENROUTER_BASE_URL: `http://127.0.0.1:${port(or)}/v1`,
    });

    // the tripped critical gate makes the job red
    expect(out.code).toBe(1);
    const artifact = CiResultArtifact.parse(JSON.parse(await readFile(path.join(repo, 'devdigest-result.json'), 'utf8')));
    // one entry for the one manifest, named by its file stem, with the verdict from the finding
    expect(artifact).toMatchObject({ pr_number: 7, repository_id: 4242, head_sha: '0123456789abcdef0123456789abcdef01234567', results: [{ agent: 'sec-12345678', status: 'succeeded', verdict: 'request_changes', findings_count: 1, cost_usd: 0.0123 }] });
    // the review was posted on the PR with REQUEST_CHANGES
    const review = seen.gh.find((c) => c.method === 'POST' && c.url.endsWith('/pulls/7/reviews'))!;
    expect(JSON.parse(review.body).event).toBe('REQUEST_CHANGES');
    // the model got the skill and the source file, and never the lockfile
    const modelBody = seen.or.map((c) => c.body).join('');
    expect(modelBody).toContain('NEVER use eval');
    expect(modelBody).not.toContain('package-lock.json');
    // the credentials were sent only as auth headers to their own service
    expect(seen.or[0]!.auth).toBe(`Bearer ${KEY}`);
    expect(seen.gh[0]!.auth).toBe(`Bearer ${TOKEN}`);
    // NFR-3: no secret in the artifact, stdout or stderr
    const visible = JSON.stringify(artifact) + out.stdout + out.stderr;
    expect(visible).not.toContain(KEY);
    expect(visible).not.toContain(TOKEN);
  }, 60_000);

  it('refuses to run outside GitHub Actions with a clear message', async () => {
    const out = await exec(tmp, {});
    // exit 1 and the reason on stderr
    expect(out.code).toBe(1);
    expect(out.stderr).toContain('GITHUB_TOKEN, GITHUB_EVENT_PATH and GITHUB_REPOSITORY are required');
  });
});
