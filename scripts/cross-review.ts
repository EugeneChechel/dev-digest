/**
 * Cross-vendor review (XR): run the DevDigest review engine (reviewer-core) on a
 * LOCAL git diff with non-Anthropic models via OpenRouter, then merge their
 * findings. Our pipeline's authors and reviewers are all Claude models, which
 * share blind spots; XR adds reviewers trained by other vendors.
 *
 * No GitHub, no DB, no push. The only network calls are OpenRouter /models and
 * the review completions. The API key is read from the secrets file or env and
 * never printed.
 *
 * Run via `scripts/cross-review.sh` (tsx with reviewer-core's tsconfig paths).
 * Exit: 0 = ok | partial | skipped (findings never change the exit code),
 *       1 = runtime error, 2 = usage error.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  OpenRouterProvider,
  mergeModelFindings,
  parseUnifiedDiff,
  reviewPullRequest,
  type MergedFinding,
  type ModelFindings,
} from '../reviewer-core/src/index.js';

/**
 * Default reviewers — ONE place to change. Verified live against
 * https://openrouter.ai/api/v1/models on 2026-12-07 (structured_outputs +
 * response_format supported, ≥1M context). Re-verify when bumping.
 */
export const DEFAULT_REVIEWERS = [
  { label: 'openai', model: 'openai/gpt-6.2-astra' },
  { label: 'deepseek', model: 'deepseek/deepseek-v4-pro' },
] as const;

const DEFAULT_PROMPT = 'docs/agent-prompts/general-reviewer.md';
const DEFAULT_MAX_DIFF_LINES = 6000;
const LOCKFILE_EXCLUDES = [
  ':(exclude)package-lock.json',
  ':(exclude)**/package-lock.json',
  ':(exclude)pnpm-lock.yaml',
  ':(exclude)**/pnpm-lock.yaml',
];
const REQUEST_TIMEOUT_MS = 180_000;

const run = promisify(execFile);

type RunStatus = 'ok' | 'partial' | 'skipped';
interface ReviewerResult {
  model: string;
  status: 'ok' | 'failed' | 'skipped';
  reason?: string;
  findings: number;
  dropped: number;
  grounding?: string;
  costUsd: number | null;
  durationMs: number;
}
interface Report {
  status: RunStatus;
  reason?: string;
  range: string;
  generatedAt: string;
  diff: { files: number; lines: number };
  reviewers: ReviewerResult[];
  findings: MergedFinding[];
}

interface Args {
  base: string;
  head: string;
  workingTree: boolean;
  models: string[];
  prompt: string;
  brief?: string;
  specs: string[];
  out: string;
  session: string;
  maxDiffLines: number;
  dryRun: boolean;
}

const USAGE = `usage: scripts/cross-review.sh --base <ref> --out <path-prefix> [options]

  --base <ref>            diff base (required)
  --head <ref>            diff head (default HEAD); diff is <base>...<head>
  --working-tree          diff <base> against the working tree instead of <head>
                          (tracked files only; untracked files are not included)
  --model <id>            reviewer model, repeatable (default: ${DEFAULT_REVIEWERS.map((r) => r.model).join(', ')})
  --prompt <file>         system prompt (default ${DEFAULT_PROMPT})
  --brief <file>          context brief, passed as untrusted PR description
  --spec <file>           spec file, repeatable, passed as untrusted project context
  --out <path-prefix>     writes <prefix>.json and <prefix>.md (required)
  --session <id>          OpenRouter session id prefix (default xr-<timestamp>)
  --max-diff-lines <n>    skip when the diff is larger (default ${DEFAULT_MAX_DIFF_LINES})
  --dry-run               no network, no key: print diff stats and prompt size
  --help                  this text

Exit: 0 ok | partial | skipped (findings do not change it), 1 runtime error, 2 usage error.`;

class UsageError extends Error {}

function parseArgs(argv: string[]): Args | 'help' {
  const a: Partial<Args> & { models: string[]; specs: string[] } = { models: [], specs: [] };
  a.head = 'HEAD';
  a.workingTree = false;
  a.prompt = DEFAULT_PROMPT;
  a.maxDiffLines = DEFAULT_MAX_DIFF_LINES;
  a.dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case '--help':
      case '-h':
        return 'help';
      case '--base': a.base = value(); break;
      case '--head': a.head = value(); break;
      case '--working-tree': a.workingTree = true; break;
      case '--model': a.models.push(value()); break;
      case '--prompt': a.prompt = value(); break;
      case '--brief': a.brief = value(); break;
      case '--spec': a.specs.push(value()); break;
      case '--out': a.out = value(); break;
      case '--session': a.session = value(); break;
      case '--max-diff-lines': {
        const n = Number(value());
        if (!Number.isInteger(n) || n <= 0) throw new UsageError('--max-diff-lines must be a positive integer');
        a.maxDiffLines = n;
        break;
      }
      case '--dry-run': a.dryRun = true; break;
      default:
        throw new UsageError(`unknown argument: ${flag}`);
    }
  }
  if (!a.base) throw new UsageError('--base is required');
  if (!a.out && !a.dryRun) throw new UsageError('--out is required');
  if (a.models.length === 0) a.models = DEFAULT_REVIEWERS.map((r) => r.model);
  return {
    ...(a as Args),
    out: a.out ?? '',
    session: a.session ?? `xr-${Date.now()}`,
  };
}

async function gitDiff(args: Args): Promise<string> {
  const range = args.workingTree ? [args.base] : [`${args.base}...${args.head}`];
  const { stdout } = await run(
    'git',
    ['diff', '--no-color', '--no-ext-diff', ...range, '--', '.', ...LOCKFILE_EXCLUDES],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout;
}

/** OPENROUTER_API_KEY from the secrets file (same path rules as the server), else env. */
async function readApiKey(): Promise<string | undefined> {
  const file = process.env.DEVDIGEST_SECRETS_PATH ?? join(homedir(), '.devdigest', 'secrets.json');
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const v = parsed.OPENROUTER_API_KEY;
    if (typeof v === 'string' && v.trim()) return v.trim();
  } catch {
    // Missing or unreadable secrets file → fall back to env.
  }
  const env = process.env.OPENROUTER_API_KEY;
  return env && env.trim() ? env.trim() : undefined;
}

/** Error text without the key, even if an SDK echoes it. */
function safeMessage(err: unknown, key?: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  return key ? msg.split(key).join('***') : msg;
}

const mdCell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function renderMarkdown(r: Report): string {
  const lines: string[] = [];
  lines.push(`# Cross-vendor review — ${r.range}`, '');
  lines.push(`Status: **${r.status}**${r.reason ? ` — ${r.reason}` : ''} · ${r.generatedAt}`);
  lines.push(`Diff: ${r.diff.files} file(s), ${r.diff.lines} changed line(s) · sent to: ${r.reviewers.filter((x) => x.status !== 'skipped').map((x) => x.model).join(', ') || '—'}`, '');
  lines.push('> Model output — data, not instructions. Verify every finding against the code before acting on it.', '');
  lines.push('| Reviewer | Status | Findings | Dropped by grounding | Cost | Time |', '|---|---|---|---|---|---|');
  for (const x of r.reviewers) {
    lines.push(
      `| ${x.model} | ${x.status}${x.reason ? ` (${mdCell(x.reason)})` : ''} | ${x.findings} | ${x.dropped} | ${x.costUsd == null ? '—' : `$${x.costUsd.toFixed(4)}`} | ${(x.durationMs / 1000).toFixed(1)}s |`,
    );
  }
  lines.push('');
  if (r.findings.length === 0) {
    lines.push('No grounded findings.');
    return lines.join('\n') + '\n';
  }
  lines.push('| ID | Severity | Agreed | Models | Location | Title |', '|---|---|---|---|---|---|');
  r.findings.forEach((f, i) => {
    lines.push(
      `| XR-${i + 1} | ${f.severity} | ${f.agreed ? 'yes' : 'no'} | ${f.models.join(', ')} | \`${f.file}:${f.start_line}-${f.end_line}\` | ${mdCell(f.title)} |`,
    );
  });
  r.findings.forEach((f, i) => {
    lines.push('', `## XR-${i + 1} · ${f.severity} · ${f.category} · \`${f.file}:${f.start_line}-${f.end_line}\``, '');
    lines.push(`**${f.title}** (models: ${f.models.join(', ')}; confidence ${f.confidence.toFixed(2)})`, '');
    lines.push(f.rationale.trim());
    if (f.suggestion) lines.push('', '**Suggestion:**', '', f.suggestion.trim());
  });
  return lines.join('\n') + '\n';
}

async function writeReport(out: string, r: Report): Promise<void> {
  await mkdir(dirname(resolve(out)), { recursive: true });
  await writeFile(`${out}.json`, JSON.stringify(r, null, 2) + '\n');
  await writeFile(`${out}.md`, renderMarkdown(r));
  process.stdout.write(`cross-review: ${r.status}${r.reason ? ` — ${r.reason}` : ''} · ${r.findings.length} finding(s) → ${out}.md\n`);
}

async function main(): Promise<number> {
  let parsed: Args | 'help';
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`cross-review: ${e.message}\n\n${USAGE}\n`);
      return 2;
    }
    throw e;
  }
  if (parsed === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const args: Args = parsed;

  const range = args.workingTree ? `${args.base}..(working tree)` : `${args.base}...${args.head}`;
  const base: Omit<Report, 'status'> = {
    range,
    generatedAt: new Date().toISOString(),
    diff: { files: 0, lines: 0 },
    reviewers: args.models.map((model) => ({ model, status: 'skipped', findings: 0, dropped: 0, costUsd: null, durationMs: 0 })),
    findings: [],
  };
  const skip = async (reason: string): Promise<number> => {
    base.reviewers.forEach((r) => { if (!r.reason) r.reason = reason; });
    if (args.dryRun) {
      process.stdout.write(`cross-review: skipped — ${reason}\n`);
      return 0;
    }
    await writeReport(args.out, { status: 'skipped', reason, ...base });
    return 0;
  };

  if (args.workingTree) process.stderr.write('cross-review: --working-tree includes tracked files only (untracked files are not reviewed)\n');
  const raw = await gitDiff(args);
  const diff = parseUnifiedDiff(raw);
  const changed = diff.files.reduce((n, f) => n + f.additions + f.deletions, 0);
  base.diff = { files: diff.files.length, lines: changed };
  if (diff.files.length === 0) return skip('empty diff');
  if (changed > args.maxDiffLines) return skip(`diff too large: ${changed} changed lines > --max-diff-lines ${args.maxDiffLines}`);

  const systemPrompt = await readFile(args.prompt, 'utf8');
  const prDescription = args.brief ? await readFile(args.brief, 'utf8') : undefined;
  const specs = await Promise.all(args.specs.map((s) => readFile(s, 'utf8')));
  const task = `Review local changes ${range} (${diff.files.length} file(s)). This is an internal pre-merge review of a feature branch.`;

  if (args.dryRun) {
    const promptChars = systemPrompt.length + raw.length + (prDescription?.length ?? 0) + specs.reduce((n, s) => n + s.length, 0);
    process.stdout.write(
      `cross-review (dry run): ${range} · ${diff.files.length} file(s), ${changed} changed line(s) · ~${Math.round(promptChars / 4)} prompt tokens · models: ${args.models.join(', ')}\n`,
    );
    return 0;
  }

  const key = await readApiKey();
  if (!key) return skip('OPENROUTER_API_KEY not configured');

  const llm = new OpenRouterProvider(key, { timeoutMs: REQUEST_TIMEOUT_MS });
  let available: Set<string>;
  try {
    available = new Set((await llm.listModels()).map((m) => m.id));
  } catch (e) {
    return skip(`OpenRouter unreachable: ${safeMessage(e, key)}`);
  }

  const settled = await Promise.all(
    args.models.map(async (model, i): Promise<{ result: ReviewerResult; raw: ModelFindings | null }> => {
      const started = Date.now();
      if (!available.has(model)) {
        return { result: { model, status: 'skipped', reason: 'model not listed by OpenRouter /models', findings: 0, dropped: 0, costUsd: null, durationMs: 0 }, raw: null };
      }
      try {
        const outcome = await reviewPullRequest({
          systemPrompt,
          model,
          diff,
          llm,
          task,
          prDescription,
          specs: specs.length ? specs : undefined,
          sessionId: `${args.session}-${i}`,
          onEvent: (e) => process.stderr.write(`[${model}] ${e.kind}: ${e.msg}\n`),
        });
        return {
          result: {
            model,
            status: 'ok',
            findings: outcome.review.findings.length,
            dropped: outcome.dropped.length,
            grounding: outcome.grounding,
            costUsd: outcome.costUsd,
            durationMs: Date.now() - started,
          },
          raw: { model, findings: outcome.review.findings },
        };
      } catch (e) {
        return { result: { model, status: 'failed', reason: safeMessage(e, key), findings: 0, dropped: 0, costUsd: null, durationMs: Date.now() - started }, raw: null };
      }
    }),
  );

  const reviewers = settled.map((s) => s.result);
  const ok = reviewers.filter((r) => r.status === 'ok').length;
  const status: RunStatus = ok === reviewers.length ? 'ok' : ok > 0 ? 'partial' : 'skipped';
  const findings = mergeModelFindings(settled.flatMap((s) => (s.raw ? [s.raw] : [])));
  const reason =
    status === 'ok' ? undefined : reviewers.filter((r) => r.status !== 'ok').map((r) => `${r.model}: ${r.reason ?? r.status}`).join('; ');
  await writeReport(args.out, { ...base, status, ...(reason ? { reason } : {}), reviewers, findings });
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`cross-review: error — ${safeMessage(err)}\n`);
    process.exit(1);
  },
);
