import { createHash } from 'node:crypto';
import { parse as parseYaml } from 'yaml';
import {
  AgentManifest,
  type CiAgentResult,
  type CiPostAs,
  type CiResultArtifact,
  type GitHubReviewPayload,
  type LLMProvider,
  type Verdict,
} from '@devdigest/shared';
import {
  gateTriggered,
  parseUnifiedDiff,
  reviewPullRequest,
  toReviewPayload,
} from '@devdigest/reviewer-core';
import { blockPath, normalizeDiffPaths } from './diff-paths.js';
import type { RunnerGitHub } from './github.js';

/**
 * The runner's logic with everything injected, so it runs in Vitest without a
 * network (M6-export-to-ci). `main.ts` wires the real fs, GitHub and OpenRouter.
 */

// Mirrors of server/src/modules/ci/constants.ts (the runner cannot import the server).
export const AGENTS_DIR = '.devdigest/agents';
export const SKILLS_DIR = '.devdigest/skills';
export const RESULT_FILE = 'devdigest-result.json';
const WORKFLOW_PATH = '.github/workflows/devdigest-review.yml';

const SKILL_SLUG = /^[a-z0-9-]+$/;
const ERROR_MAX = 500;
const REVIEW_TASK = 'Review this pull request.';
/** GitHub rejects review and comment bodies above 65,536 characters. */
const BODY_MAX = 60_000;
/** Default diff limit when the workflow sets none (mirrors MAX_DIFF_KB on the server). */
export const DEFAULT_MAX_DIFF_KB = 300;
/** Bump when the review logic changes, so older results are not reused. */
const RESULT_KEY_VERSION = 1;
/**
 * Hidden first line of every posted result. A later job with the same key (same filtered
 * diff, manifest, skills and post mode) reuses it instead of calling the model again.
 */
const MARKER = /^<!-- devdigest-result agent=([a-z0-9-]{1,100}) key=([0-9a-f]{64}) verdict=(approve|comment|request_changes) findings=(\d{1,5}) -->/;

export function resultMarker(m: { agent: string; key: string; verdict: Verdict; findings: number }): string {
  return `<!-- devdigest-result agent=${m.agent} key=${m.key} verdict=${m.verdict} findings=${m.findings} -->`;
}

/** Earlier results by `agent:key`, read from bodies the Actions bot posted. */
export function parseMarkers(bodies: string[]): Map<string, { verdict: Verdict; findings: number }> {
  const out = new Map<string, { verdict: Verdict; findings: number }>();
  for (const body of bodies) {
    const m = MARKER.exec(body);
    if (m) out.set(`${m[1]}:${m[2]}`, { verdict: m[3] as Verdict, findings: Number(m[4]) });
  }
  return out;
}

export function resultKey(parts: { diff: string; manifest: string; skills: string[]; postAs: CiPostAs }): string {
  return createHash('sha256')
    .update(JSON.stringify([RESULT_KEY_VERSION, parts.diff, parts.manifest, parts.skills, parts.postAs]))
    .digest('hex');
}

/** Files a PR can change without being worth a review (spec "Excluded from review"). */
const EXCLUDED_PREFIXES = ['.devdigest/'];
const EXCLUDED_PATHS = [WORKFLOW_PATH];
const EXCLUDED_BASENAMES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'Cargo.lock',
  'composer.lock',
  'Gemfile.lock',
  'poetry.lock',
  'uv.lock',
  'go.sum',
];
const EXCLUDED_SUFFIXES = ['.min.js', '.min.css', '.map', '.snap'];

export function isExcluded(path: string): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return (
    EXCLUDED_PREFIXES.some((p) => path.startsWith(p)) ||
    EXCLUDED_PATHS.includes(path) ||
    EXCLUDED_BASENAMES.includes(base) ||
    EXCLUDED_SUFFIXES.some((s) => path.endsWith(s))
  );
}

/**
 * Drop the `diff --git` sections of excluded files. Quoted (non-ASCII) paths are decoded
 * first, so the engine and grounding see real paths. A section's file comes from its
 * `+++`/`---`/`rename to` lines, not from the ambiguous `diff --git` header.
 */
export function filterDiff(raw: string): string {
  const lines = normalizeDiffPaths(raw).split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    let j = i + 1;
    while (j < lines.length && !lines[j]!.startsWith('diff --git ')) j++;
    const section = lines.slice(i, j);
    const path = lines[i]!.startsWith('diff --git ') ? blockPath(section) : null;
    if (path === null || !isExcluded(path)) out.push(...section);
    i = j;
  }
  return out.join('\n');
}

export interface RunnerFiles {
  /** File names (not paths) directly inside `dir`; empty when the dir is missing. */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, contents: string): Promise<void>;
}

export interface RunDeps {
  files: RunnerFiles;
  github: RunnerGitHub;
  /** null when the key is missing: agents then fail with that reason (a PR with no reviewable files still passes). */
  llm: LLMProvider | null;
  postAs: CiPostAs;
  now: () => number;
  log: (line: string) => void;
  pr: { number: number | null; title: string; body: string; headSha: string };
  /** GitHub id of the repo the job runs in (from the event payload). */
  repositoryId: number;
  /** Largest filtered diff (KB) sent to the model; above it every agent fails without a call. */
  maxDiffKb?: number;
  /** Secret values to mask in error texts. */
  secrets: string[];
}

export interface RunOutcome {
  artifact: CiResultArtifact | null;
  exitCode: 0 | 1;
}

interface Pending {
  slug: string;
  result: CiAgentResult;
  payload: GitHubReviewPayload | null;
  gated: boolean;
}

const VERDICT_BY_EVENT: Record<GitHubReviewPayload['event'], Verdict> = {
  APPROVE: 'approve',
  COMMENT: 'comment',
  REQUEST_CHANGES: 'request_changes',
};

function mask(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('***');
  return out.slice(0, ERROR_MAX);
}

function toSlug(file: string): string {
  const stem = file.replace(/\.ya?ml$/, '').toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return stem.slice(0, 100) || 'agent';
}

function failedResult(slug: string, error: string): CiAgentResult {
  return {
    agent: slug,
    status: 'failed',
    error,
    verdict: null,
    findings_count: null,
    cost_usd: null,
    duration_ms: null,
  };
}

export async function runAgents(deps: RunDeps): Promise<RunOutcome> {
  const { files, github, log } = deps;
  const err = (e: unknown) => mask(e instanceof Error ? e.message : String(e), deps.secrets);

  const manifestFiles = (await files.list(AGENTS_DIR))
    .filter((f) => /\.ya?ml$/.test(f))
    .sort();
  if (manifestFiles.length === 0) {
    log(`No agent manifests in ${AGENTS_DIR}`);
    return { artifact: null, exitCode: 1 };
  }

  const finish = async (pending: Pending[], exitCode: 0 | 1): Promise<RunOutcome> => {
    const artifact: CiResultArtifact = {
      pr_number: deps.pr.number,
      repository_id: deps.repositoryId,
      head_sha: deps.pr.headSha,
      results: pending.map((p) => p.result),
    };
    await files.write(RESULT_FILE, JSON.stringify(artifact));
    for (const p of pending) {
      const count = p.result.findings_count != null ? ` (${p.result.findings_count} findings)` : '';
      // Already masked; one line, so the text cannot start a `::workflow command::` of its own.
      const reason = p.result.error ? `: ${p.result.error.replace(/\s+/g, ' ')}` : '';
      log(`${p.slug}: ${p.result.status}${count}${reason}`);
    }
    return { artifact, exitCode };
  };

  const pending: Pending[] = manifestFiles.map((f) => ({
    slug: toSlug(f),
    result: failedResult(toSlug(f), 'not processed'),
    payload: null,
    gated: false,
  }));

  // The diff of the PR without excluded files; a failure here fails every agent.
  let diffRaw: string;
  try {
    diffRaw = filterDiff(await github.getDiff());
  } catch (e) {
    for (const p of pending) p.result = failedResult(p.slug, `Could not read the PR diff: ${err(e)}`);
    return finish(pending, 1);
  }
  const diff = parseUnifiedDiff(diffRaw);

  // A size cap keeps one huge PR from costing much; failing (not passing) keeps the gate.
  const maxKb = deps.maxDiffKb ?? DEFAULT_MAX_DIFF_KB;
  const diffKb = Math.ceil(Buffer.byteLength(diffRaw, 'utf8') / 1024);
  if (diff.files.length > 0 && diffKb > maxKb) {
    const reason = `The PR diff is ${diffKb} KB after excluded files, above the ${maxKb} KB limit (DEVDIGEST_MAX_DIFF_KB in the workflow). No model was called.`;
    for (const p of pending) p.result = failedResult(p.slug, reason);
    return finish(pending, 1);
  }

  if (diff.files.length === 0) {
    for (const p of pending) {
      p.result = {
        agent: p.slug,
        status: 'no_findings',
        error: null,
        verdict: null,
        findings_count: null,
        cost_usd: null,
        duration_ms: null,
      };
    }
    return finish(pending, 0);
  }

  // Results posted by earlier jobs of this PR; without them every agent is reviewed.
  let earlier = new Map<string, { verdict: Verdict; findings: number }>();
  if (deps.postAs !== 'none') {
    try {
      earlier = parseMarkers(await github.listOwnBodies(deps.postAs === 'pr_comment' ? 'comment' : 'review'));
    } catch (e) {
      log(`Could not read earlier results, reviewing again: ${err(e).replace(/\s+/g, ' ')}`);
    }
  }

  for (const [i, file] of manifestFiles.entries()) {
    const p = pending[i]!;
    const started = deps.now();
    try {
      if (!deps.llm) throw new Error('OPENROUTER_API_KEY is not set in the repository secrets');
      const manifestText = await files.read(`${AGENTS_DIR}/${file}`);
      const manifest = AgentManifest.parse(parseYaml(manifestText));
      const skills: string[] = [];
      for (const slug of manifest.skills) {
        if (!SKILL_SLUG.test(slug)) throw new Error(`Invalid skill slug "${slug.slice(0, 60)}"`);
        skills.push(await files.read(`${SKILLS_DIR}/${slug}.md`));
      }
      const key = resultKey({ diff: diffRaw, manifest: manifestText, skills, postAs: deps.postAs });
      const reused = earlier.get(`${p.slug}:${key}`);
      if (reused) {
        // Same diff and agent as a result already on the PR: no model call, no new post.
        p.gated = reused.verdict === 'request_changes';
        p.result = {
          agent: p.slug,
          status: 'succeeded',
          error: null,
          verdict: reused.verdict,
          findings_count: reused.findings,
          cost_usd: 0,
          duration_ms: Math.max(0, Math.round(deps.now() - started)),
        };
        log(`${p.slug}: reusing the result already posted for this diff`);
        continue;
      }
      const outcome = await reviewPullRequest({
        systemPrompt: manifest.system_prompt,
        model: manifest.model,
        diff,
        llm: deps.llm,
        strategy: manifest.strategy,
        skills,
        // Title and body are untrusted: they travel only inside the engine's wrapped block.
        prDescription: `${deps.pr.title}\n\n${deps.pr.body}`,
        task: REVIEW_TASK,
      });
      const payload = toReviewPayload(outcome.review, {
        title: manifest.name,
        failOn: manifest.ci_fail_on,
        diff,
      });
      const findings = Math.min(outcome.review.findings.length, 10_000);
      p.payload = {
        ...payload,
        body: `${resultMarker({ agent: p.slug, key, verdict: VERDICT_BY_EVENT[payload.event], findings })}\n${payload.body}`,
      };
      p.gated = gateTriggered(outcome.review.findings, manifest.ci_fail_on);
      p.result = {
        agent: p.slug,
        status: 'succeeded',
        error: null,
        verdict: VERDICT_BY_EVENT[payload.event],
        findings_count: findings,
        cost_usd:
          outcome.costUsd != null && Number.isFinite(outcome.costUsd)
            ? Math.min(Math.max(outcome.costUsd, 0), 10_000)
            : null,
        duration_ms: Math.max(0, Math.round(deps.now() - started)),
      };
    } catch (e) {
      p.result = {
        ...failedResult(p.slug, err(e)),
        duration_ms: Math.max(0, Math.round(deps.now() - started)),
      };
    }
  }

  // Posts after all reviews: agents whose gate did not trip first, tripped ones last.
  const toPost = [...pending.filter((p) => !p.gated), ...pending.filter((p) => p.gated)];
  if (deps.postAs !== 'none') {
    for (const p of toPost) {
      if (!p.payload) continue;
      try {
        await post(deps, p.payload);
      } catch (e) {
        p.result = { ...p.result, status: 'failed', error: `Could not post the result: ${err(e)}` };
      }
    }
  }

  const bad = pending.some((p) => p.gated || p.result.status === 'failed');
  return finish(pending, bad ? 1 : 0);
}

/** Keeps a body under GitHub's limit; the full result stays in the job's artifact. */
export function capBody(body: string): string {
  if (body.length <= BODY_MAX) return body;
  return `${body.slice(0, BODY_MAX)}\n\n_…cut to fit GitHub's limit; ${body.length - BODY_MAX} characters left out._`;
}

async function post(deps: RunDeps, payload: GitHubReviewPayload): Promise<void> {
  const body = capBody(payload.body);
  if (deps.postAs === 'pr_comment') {
    await deps.github.postComment(body);
    return;
  }
  const attempts: GitHubReviewPayload[] = [{ ...payload, body }];
  // One inline comment GitHub cannot anchor rejects the whole review: the body lists every finding.
  if (payload.comments?.length) attempts.push({ body, event: payload.event });
  // GitHub can refuse an APPROVE (e.g. "Actions may not approve"); the verdict stays `approve`.
  if (payload.event === 'APPROVE') attempts.push({ body, event: 'COMMENT' });
  let last: unknown;
  for (const attempt of attempts) {
    try {
      await deps.github.postReview(attempt);
      return;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
