import type { GitHubReviewPayload } from '@devdigest/shared';

/** Login of the GITHUB_TOKEN in Actions: the only author whose result markers are trusted. */
export const ACTIONS_BOT = 'github-actions[bot]';
/** Pages of 100 read when looking for earlier results (a PR with more is reviewed again). */
const MAX_PAGES = 10;

/** The GitHub calls the runner needs (M6-export-to-ci). Plain `fetch`, no octokit. */
export interface RunnerGitHub {
  /** Bodies of the reviews (`review`) or PR comments (`comment`) posted by the Actions bot. */
  listOwnBodies(kind: 'review' | 'comment'): Promise<string[]>;
  /** The PR's unified diff. */
  getDiff(): Promise<string>;
  /** One review with optional inline comments. */
  postReview(review: GitHubReviewPayload): Promise<void>;
  /** One plain PR comment. */
  postComment(body: string): Promise<void>;
}

export interface GitHubOptions {
  apiUrl: string;
  token: string;
  /** "owner/name" */
  repo: string;
  prNumber: number;
  fetchImpl?: typeof fetch;
}

const REQUEST_TIMEOUT_MS = 60_000;
const ERROR_BODY_MAX = 300;

export function createGitHub(opts: GitHubOptions): RunnerGitHub {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = `${opts.apiUrl.replace(/\/+$/, '')}/repos/${opts.repo}`;

  async function call(path: string, init: { method: string; accept: string; body?: unknown }) {
    const res = await doFetch(`${base}${path}`, {
      method: init.method,
      headers: {
        Accept: init.accept,
        Authorization: `Bearer ${opts.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, ERROR_BODY_MAX);
      throw new Error(`GitHub ${init.method} ${path} failed: ${res.status} ${text}`.trim());
    }
    return res;
  }

  return {
    async listOwnBodies(kind) {
      const path = kind === 'review' ? `/pulls/${opts.prNumber}/reviews` : `/issues/${opts.prNumber}/comments`;
      const bodies: string[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await call(`${path}?per_page=100&page=${page}`, { method: 'GET', accept: 'application/vnd.github+json' });
        const items = (await res.json()) as Array<{ body?: string | null; user?: { login?: string } | null }>;
        // Only the bot's own posts: anyone can write a comment that looks like a marker.
        for (const it of items) if (it.user?.login === ACTIONS_BOT && it.body) bodies.push(it.body);
        if (items.length < 100) break;
      }
      return bodies;
    },
    async getDiff() {
      const res = await call(`/pulls/${opts.prNumber}`, {
        method: 'GET',
        accept: 'application/vnd.github.diff',
      });
      return res.text();
    },
    async postReview(review) {
      await call(`/pulls/${opts.prNumber}/reviews`, {
        method: 'POST',
        accept: 'application/vnd.github+json',
        body: {
          body: review.body,
          event: review.event,
          ...(review.comments?.length
            ? { comments: review.comments.map((c) => ({ ...c, side: 'RIGHT' })) }
            : {}),
        },
      });
    },
    async postComment(body) {
      await call(`/issues/${opts.prNumber}/comments`, {
        method: 'POST',
        accept: 'application/vnd.github+json',
        body: { body },
      });
    },
  };
}
