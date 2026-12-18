// Covers (OctokitGitHubClient against a stubbed global fetch; no network):
//   - AC-8: commitFiles with reset=true builds on the default branch tip, not on the old CI branch tip, and force-moves the branch
//   - AC-6/AC-7: commitFiles without reset builds on the existing branch tip; an empty file goes in as its own blob
//   - AC-8: only a 404 on the branch lookup means "branch missing"; any other error is a failure, not a restart
//   - AC-6: a missing branch is created, not updated
//   - AC-24: listWorkflowRuns on a 404 workflow is [] when the repo is readable and an error when the repo is not
//   - AC-23: downloadRunArtifact reports missing, expired, too_large and returns the zip bytes otherwise
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

interface Call {
  method: string;
  path: string;
  body: any;
}
type Handler = (call: Call) => { status?: number; json?: unknown; bytes?: Uint8Array } | undefined;

/** Routes every Octokit request through `handler`; unknown routes fail the test loudly. */
function stubGitHub(handler: Handler): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const req = input instanceof Request ? input : undefined;
      const url = new URL(req ? req.url : String(input));
      const method = (req?.method ?? init?.method ?? 'GET').toUpperCase();
      const raw = req ? await req.text() : typeof init?.body === 'string' ? init.body : '';
      const call: Call = { method, path: decodeURIComponent(url.pathname), body: raw ? JSON.parse(raw) : undefined };
      calls.push(call);
      const out = handler(call);
      if (!out) return new Response(JSON.stringify({ message: `unexpected ${method} ${url.pathname}` }), { status: 418 });
      if (out.bytes) {
        return new Response(out.bytes, { status: out.status ?? 200, headers: { 'content-type': 'application/zip' } });
      }
      return new Response(JSON.stringify(out.json ?? {}), {
        status: out.status ?? 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return calls;
}

const repo = { owner: 'acme', name: 'api' };
const github = () => new OctokitGitHubClient('test-token');
const gitRoutes = (branchTip: string | null): Handler => (c) => {
  if (c.method === 'GET' && c.path === '/repos/acme/api/git/ref/heads/devdigest/ci') {
    return branchTip ? { json: { object: { sha: branchTip } } } : { status: 404, json: { message: 'Not Found' } };
  }
  if (c.method === 'GET' && c.path === '/repos/acme/api/git/ref/heads/main') return { json: { object: { sha: 'main-tip' } } };
  if (c.method === 'GET' && c.path.startsWith('/repos/acme/api/git/commits/')) return { json: { tree: { sha: 'tree-of-parent' } } };
  if (c.method === 'POST' && c.path === '/repos/acme/api/git/blobs') return { status: 201, json: { sha: 'empty-blob' } };
  if (c.method === 'POST' && c.path === '/repos/acme/api/git/trees') return { status: 201, json: { sha: 'new-tree' } };
  if (c.method === 'POST' && c.path === '/repos/acme/api/git/commits') return { status: 201, json: { sha: 'new-commit' } };
  if (c.method === 'PATCH' && c.path === '/repos/acme/api/git/refs/heads/devdigest/ci') return { json: {} };
  if (c.method === 'POST' && c.path === '/repos/acme/api/git/refs') return { status: 201, json: {} };
  return undefined;
};
const payload = (reset: boolean) => ({
  branch: 'devdigest/ci',
  base: 'main',
  message: 'Add agent',
  files: [
    { path: '.devdigest/a.yaml', contents: 'name: a' },
    { path: '.devdigest/memory.jsonl', contents: '' },
  ],
  reset,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('commitFiles', () => {
  it('AC-8 restarts the branch from the default branch tip when reset is set', async () => {
    const calls = stubGitHub(gitRoutes('old-ci-tip'));
    await github().commitFiles(repo, payload(true));
    const commit = calls.find((c) => c.method === 'POST' && c.path.endsWith('/git/commits'))!;
    // the new commit's parent is the default branch tip, so old branch content is dropped
    expect(commit.body.parents).toEqual(['main-tip']);
    const update = calls.find((c) => c.method === 'PATCH')!;
    // the existing branch is moved to the new commit by force
    expect(update.body).toMatchObject({ sha: 'new-commit', force: true });
  });

  it('AC-7 builds on the existing branch tip when reset is not set, and stores an empty file as a blob', async () => {
    const calls = stubGitHub(gitRoutes('old-ci-tip'));
    await github().commitFiles(repo, payload(false));
    const commit = calls.find((c) => c.method === 'POST' && c.path.endsWith('/git/commits'))!;
    // agents already on the branch stay: the parent is the branch tip
    expect(commit.body.parents).toEqual(['old-ci-tip']);
    // a fast-forward only, so a commit that landed meanwhile is not overwritten (CR-8)
    const update = calls.find((c) => c.method === 'PATCH')!;
    expect(update.body).toMatchObject({ sha: 'new-commit', force: false });
    // the default branch tip is never read in this case
    expect(calls.some((c) => c.path.endsWith('/git/ref/heads/main'))).toBe(false);
    const tree = calls.find((c) => c.method === 'POST' && c.path.endsWith('/git/trees'))!;
    // the new tree is layered on the parent's tree, so unrelated files are kept
    expect(tree.body.base_tree).toBe('tree-of-parent');
    // an empty file cannot be inline content: it goes by blob sha
    expect(tree.body.tree).toEqual([
      expect.objectContaining({ path: '.devdigest/a.yaml', content: 'name: a' }),
      expect.objectContaining({ path: '.devdigest/memory.jsonl', sha: 'empty-blob' }),
    ]);
  });

  it('AC-6 creates the branch when it does not exist (404)', async () => {
    const calls = stubGitHub(gitRoutes(null));
    await github().commitFiles(repo, payload(false));
    const created = calls.find((c) => c.method === 'POST' && c.path === '/repos/acme/api/git/refs')!;
    // a missing branch is created from the default branch tip
    expect(created.body).toMatchObject({ ref: 'refs/heads/devdigest/ci', sha: 'new-commit' });
    const commit = calls.find((c) => c.method === 'POST' && c.path.endsWith('/git/commits'))!;
    expect(commit.body.parents).toEqual(['main-tip']);
  });

  it('AC-8 does not treat a non-404 read error as "branch missing"', async () => {
    const calls = stubGitHub((c) =>
      c.path === '/repos/acme/api/git/ref/heads/devdigest/ci' ? { status: 403, json: { message: 'Resource not accessible' } } : undefined,
    );
    // the failure surfaces instead of silently restarting the branch
    await expect(github().commitFiles(repo, payload(true))).rejects.toThrow(/not accessible/i);
    // nothing was written to GitHub
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
});

describe('listWorkflowRuns', () => {
  const runsPath = '/repos/acme/api/actions/workflows/devdigest-review.yml/runs';

  it('AC-20 maps completed runs with attempt, head repo and PR number', async () => {
    stubGitHub((c) =>
      c.path === runsPath
        ? {
            json: {
              workflow_runs: [
                {
                  id: 9,
                  run_attempt: 2,
                  conclusion: 'success',
                  html_url: 'https://github.com/acme/api/actions/runs/9',
                  run_started_at: '2026-01-15T10:00:00Z',
                  created_at: '2026-01-15T09:59:00Z',
                  pull_requests: [{ number: 7 }],
                  head_repository: { full_name: 'acme/api' },
                  head_sha: '0123456789abcdef0123456789abcdef01234567',
                  repository: { id: 4242 },
                },
              ],
            },
          }
        : undefined,
    );
    const runs = await github().listWorkflowRuns(repo, 'devdigest-review.yml', 100);
    // the run is mapped to the port shape the refresh uses
    expect(runs).toEqual([
      {
        id: 9,
        attempt: 2,
        conclusion: 'success',
        url: 'https://github.com/acme/api/actions/runs/9',
        startedAt: '2026-01-15T10:00:00Z',
        prNumber: 7,
        headRepo: 'acme/api',
        headSha: '0123456789abcdef0123456789abcdef01234567',
        repoId: 4242,
      },
    ]);
  });

  it('AC-24 returns [] on a 404 workflow when the repo itself is readable', async () => {
    stubGitHub((c) => {
      if (c.path === runsPath) return { status: 404, json: { message: 'Not Found' } };
      if (c.path === '/repos/acme/api') return { json: { default_branch: 'main' } };
      return undefined;
    });
    // the workflow is simply not merged yet: no runs, no error
    await expect(github().listWorkflowRuns(repo, 'devdigest-review.yml', 100)).resolves.toEqual([]);
  });

  it('AC-24 throws when the 404 means the repo is not reachable', async () => {
    stubGitHub((c) => (c.path === runsPath || c.path === '/repos/acme/api' ? { status: 404, json: { message: 'Not Found' } } : undefined));
    // a wrong token or repo must not look like "no runs"
    await expect(github().listWorkflowRuns(repo, 'devdigest-review.yml', 100)).rejects.toThrow(/not found/i);
  });
});

describe('downloadRunArtifact', () => {
  const listPath = '/repos/acme/api/actions/runs/9/artifacts';
  const artifact = (over: Record<string, unknown> = {}) => ({
    json: { total_count: 1, artifacts: [{ id: 5, name: 'devdigest-result-1', size_in_bytes: 100, expired: false, ...over }] },
  });

  it('AC-23 reports a run without the artifact as missing', async () => {
    stubGitHub((c) => (c.path === listPath ? { json: { total_count: 0, artifacts: [] } } : undefined));
    // no artifact of that name: reason "missing"
    await expect(github().downloadRunArtifact(repo, 9, 'devdigest-result-1', 1000)).resolves.toEqual({ ok: false, reason: 'missing' });
  });

  it('AC-23 reports an expired artifact and does not download it', async () => {
    const calls = stubGitHub((c) => (c.path === listPath ? artifact({ expired: true }) : undefined));
    // GitHub marks it expired: reason "expired"
    await expect(github().downloadRunArtifact(repo, 9, 'devdigest-result-1', 1000)).resolves.toEqual({ ok: false, reason: 'expired' });
    // no download request is made
    expect(calls).toHaveLength(1);
  });

  it('AC-23 reports an oversized artifact before downloading it, and by real size after', async () => {
    const calls = stubGitHub((c) => (c.path === listPath ? artifact({ size_in_bytes: 1001 }) : undefined));
    // the declared size is over the limit: reason "too_large", nothing downloaded
    await expect(github().downloadRunArtifact(repo, 9, 'devdigest-result-1', 1000)).resolves.toEqual({ ok: false, reason: 'too_large' });
    expect(calls).toHaveLength(1);

    // a lying size_in_bytes is caught by the size of what arrived
    stubGitHub((c) => {
      if (c.path === listPath) return artifact({ size_in_bytes: 10 });
      if (c.path.endsWith('/artifacts/5/zip')) return { bytes: new Uint8Array(2000) };
      return undefined;
    });
    await expect(github().downloadRunArtifact(repo, 9, 'devdigest-result-1', 1000)).resolves.toEqual({ ok: false, reason: 'too_large' });
  });

  it('AC-23 returns the zip bytes of a normal artifact', async () => {
    stubGitHub((c) => {
      if (c.path === listPath) return artifact();
      if (c.path.endsWith('/artifacts/5/zip')) return { bytes: new Uint8Array([80, 75, 3, 4]) };
      return undefined;
    });
    const res = await github().downloadRunArtifact(repo, 9, 'devdigest-result-1', 1000);
    // the bytes come back for parsing
    expect(res).toEqual({ ok: true, zip: new Uint8Array([80, 75, 3, 4]) });
  });
});
