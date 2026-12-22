import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import type { CiPostAs } from '@devdigest/shared';
import { createGitHub } from './github.js';
import { runAgents, type RunnerFiles } from './run.js';

/** Entry of the bundled runner: `node .devdigest/runner.mjs --post-as <mode>` (M6-export-to-ci). */

const POST_MODES: readonly CiPostAs[] = ['github_review', 'pr_comment', 'none'];

const files: RunnerFiles = {
  list: (dir) => readdir(dir).catch(() => []),
  read: (path) => readFile(path, 'utf8'),
  write: async (path, contents) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents, 'utf8');
  },
};

/** A positive whole number of KB, else the runner default. */
function parseMaxDiffKb(raw: string | undefined): number | undefined {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function fail(message: string): never {
  console.error(`devdigest runner: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const flag = process.argv.indexOf('--post-as');
  const postAs = (flag >= 0 ? process.argv[flag + 1] : 'github_review') as CiPostAs;
  if (!POST_MODES.includes(postAs)) fail(`--post-as must be one of ${POST_MODES.join(', ')}`);

  const env = process.env;
  const token = env.GITHUB_TOKEN;
  const eventPath = env.GITHUB_EVENT_PATH;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !eventPath || !repo) {
    fail('GITHUB_TOKEN, GITHUB_EVENT_PATH and GITHUB_REPOSITORY are required (run it in GitHub Actions)');
  }

  const event = JSON.parse(await readFile(eventPath, 'utf8')) as {
    pull_request?: { number?: number; title?: string; body?: string | null; head?: { sha?: string } };
    repository?: { id?: number };
  };
  const pr = event.pull_request;
  if (!pr?.number) fail('the Actions event is not a pull_request event');
  const headSha = pr.head?.sha;
  const repositoryId = event.repository?.id;
  if (!headSha || !repositoryId) fail('the pull_request event has no head commit or repository id');

  const apiKey = env.OPENROUTER_API_KEY;
  const llm = apiKey
    ? new OpenRouterProvider(apiKey, env.OPENROUTER_BASE_URL ? { baseURL: env.OPENROUTER_BASE_URL } : {})
    : null;

  const outcome = await runAgents({
    files,
    github: createGitHub({
      apiUrl: env.GITHUB_API_URL || 'https://api.github.com',
      token,
      repo,
      prNumber: pr.number,
    }),
    llm,
    postAs,
    now: () => Date.now(),
    log: (line) => console.log(line),
    pr: { number: pr.number, title: pr.title ?? '', body: pr.body ?? '', headSha },
    repositoryId,
    maxDiffKb: parseMaxDiffKb(env.DEVDIGEST_MAX_DIFF_KB),
    secrets: [apiKey ?? '', token],
  });
  process.exit(outcome.exitCode);
}

main().catch((e: unknown) => {
  const secrets = [process.env.OPENROUTER_API_KEY, process.env.GITHUB_TOKEN];
  let msg = e instanceof Error ? e.message : String(e);
  for (const s of secrets) if (s) msg = msg.split(s).join('***');
  fail(msg.slice(0, 500));
});
