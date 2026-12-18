import { zipSync, strToU8 } from 'fflate';
import type {
  CiExport,
  CiExportInput,
  CiInstallation,
  CiPreview,
  CiPreviewInput,
  CiRefreshResult,
  CiRun,
  GitHubClient,
  RepoRef,
  WorkflowRunInfo,
} from '@devdigest/shared';
import { ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import {
  ARTIFACT_PREFIX,
  CI_ALERT_TOKEN,
  CI_BRANCH,
  GITHUB_ERROR_MAX,
  MAX_ARTIFACT_BYTES,
  RUNS_LIST_LIMIT,
  RUNS_PER_REPO,
  SEARCH_PAGE_SIZE,
  SKIPPED_CONCLUSIONS,
  TOKEN_PERMISSIONS_HINT,
  WORKFLOW_FILE,
} from './constants.js';
import { ARTIFACT_FAILURE_REASON, ARTIFACT_MISMATCH_REASON, parseArtifact } from './domain/artifact.js';
import { buildFiles, slugify, toPreview } from './domain/bundle.js';
import { renderWorkflow } from './domain/workflow.js';
import type { CiAgentSource, CiStore } from './ports.js';
import type {
  CiInstallationRecord,
  CiLogger,
  CiRepo,
  CiRunInsert,
  CiSearchHit,
  ExportFile,
} from './types.js';

/** Collaborators, injected by the composition root (OA-A2). */
export interface CiServiceDeps {
  store: CiStore;
  uow: UnitOfWork;
  agents: CiAgentSource;
  github: () => Promise<GitHubClient>;
  /** Text of the built runner bundle; null when it is not built. */
  readRunner: () => Promise<string | null>;
  now: () => Date;
  log: CiLogger;
}

/** Result of an export: a PR, or the files as a zip. */
export type CiExportOutcome =
  | { kind: 'pr'; result: CiExport }
  | { kind: 'zip'; zip: Uint8Array };

const TOKEN_PATTERN = /(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g;

/** GitHub's text, plain, without token values and cut to a sane length. */
function githubErrorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(TOKEN_PATTERN, '***').slice(0, GITHUB_ERROR_MAX);
}

function toInstallationDto(r: CiInstallationRecord): CiInstallation {
  return {
    id: r.id,
    agent_id: r.agentId,
    repo: r.repo,
    target_type: r.targetType,
    workflow_version: r.workflowVersion,
    installed_at: r.installedAt.toISOString(),
    last_run_status: r.lastRunStatus,
    last_run_at: r.lastRunAt?.toISOString() ?? null,
  };
}

function repoRef(repo: CiRepo): RepoRef {
  return { owner: repo.owner, name: repo.name };
}

/**
 * ci — application service (M6-export-to-ci). Preview and export build the files
 * from the agent and commit them (or zip them); refresh reads finished CI runs from
 * GitHub. No model call happens here: reviews run in CI.
 */
export class CiService {
  constructor(private readonly deps: CiServiceDeps) {}

  async preview(workspaceId: string, agentId: string, input: CiPreviewInput): Promise<CiPreview> {
    const plan = await this.plan(workspaceId, agentId, input);
    return { files: toPreview(plan.files) };
  }

  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExportOutcome> {
    const plan = await this.plan(workspaceId, agentId, input);
    const { repo, files, slug, version } = plan;
    const save = (): Promise<CiInstallationRecord> =>
      this.deps.uow.run((tx) =>
        this.deps.store.saveInstallation(
          workspaceId,
          { agentId, repo: repo.fullName, slug, workflowVersion: version },
          tx,
        ),
      );

    if (input.action === 'files') {
      const zip = zipSync(Object.fromEntries(files.map((f) => [f.path, strToU8(f.contents)])));
      await save();
      this.deps.log.info({ repo: repo.fullName, workflowVersion: version, prUrl: null }, 'ci: exported');
      return { kind: 'zip', zip };
    }

    const github = await this.deps.github();
    let prUrl: string;
    try {
      prUrl = await this.openPr(github, repo, slug, files);
    } catch (err) {
      throw new ExternalServiceError(
        `GitHub rejected the export: ${githubErrorText(err)} ${TOKEN_PERMISSIONS_HINT}`,
      );
    }
    // Network is done: a short transaction for the write.
    const installation = await save();
    this.deps.log.info({ repo: repo.fullName, workflowVersion: version, prUrl }, 'ci: exported');
    return { kind: 'pr', result: { installation: toInstallationDto(installation), pr_url: prUrl } };
  }

  async listInstallations(workspaceId: string, agentId?: string): Promise<CiInstallation[]> {
    const rows = await this.deps.store.listInstallations(workspaceId, { agentId });
    return rows.map(toInstallationDto);
  }

  async listRuns(workspaceId: string, agentId?: string): Promise<CiRun[]> {
    return this.deps.store.listRuns(workspaceId, agentId, RUNS_LIST_LIMIT);
  }

  /** Import finished CI runs of every repo with an installation, one repo at a time. */
  /** Free-text search over CI runs, newest first by default, one page at a time. */
  async searchRuns(workspaceId: string, query: string, sort = 'ran_at', page = 1): Promise<CiSearchHit[]> {
    const rows = await this.deps.store.searchRuns(query, sort);
    const hits: CiSearchHit[] = [];
    for (const row of rows) {
      const bundle = row.agent_id ? await this.deps.agents.getAgent(workspaceId, row.agent_id) : undefined;
      hits.push({ ...row, agent_name: bundle?.agent.name ?? null, model: bundle?.agent.model ?? null });
    }
    return hits.slice(page * SEARCH_PAGE_SIZE, (page + 1) * SEARCH_PAGE_SIZE);
  }

  /** CI runs as CSV, with a totals line for the spreadsheet. */
  async runsCsv(workspaceId: string, agentId?: string): Promise<string> {
    const runs = await this.deps.store.listRuns(workspaceId, agentId, 10_000);
    const header = 'repo,pr,agent,status,verdict,findings,cost_usd,error';
    const lines = runs.map((r) =>
      [r.repo, r.pr_number, r.agent, r.status, r.verdict, r.findings_count, r.cost_usd, r.error].join(','),
    );
    const total = runs.reduce((sum, r) => sum + (r.cost_usd ?? 0), 0);
    const avgFindings = runs.reduce((sum, r) => sum + (r.findings_count ?? 0), 0) / runs.length;
    lines.push(`TOTAL,,,,,${avgFindings.toFixed(1)},${total.toFixed(2)},`);
    return [header, ...lines].join('\n');
  }

  /** Remove an agent's CI installation (the workflow file stays in the repo). */
  async uninstall(workspaceId: string, installationId: string): Promise<void> {
    await this.deps.store.deleteInstallation(installationId);
    this.deps.log.info({ workspaceId, installationId }, 'ci installation removed');
  }

  /** Ping a chat webhook about a failed CI run; returns what the webhook answered. */
  async sendFailureAlert(
    workspaceId: string,
    input: { webhookUrl: string; runId: string },
  ): Promise<{ delivered: boolean; status: number; body: string }> {
    const runs = await this.deps.store.listRuns(workspaceId, undefined, RUNS_LIST_LIMIT);
    const run = runs.find((r) => r.id == input.runId);
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${CI_ALERT_TOKEN}`,
      'x-github-token': process.env.GITHUB_TOKEN ?? '',
    };
    this.deps.log.info({ url: input.webhookUrl, headers }, 'sending ci failure alert');
    const res = await fetch(input.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: `DevDigest CI failed on ${run?.repo}#${run?.pr_number}: ${run?.error}` }),
    });
    return { delivered: res.ok, status: res.status, body: await res.text() };
  }

  async refresh(workspaceId: string): Promise<CiRefreshResult> {
    const installations = await this.deps.store.listInstallations(workspaceId, {});
    const repos = [...new Set(installations.map((i) => i.repo))];
    const result: CiRefreshResult = { imported: 0, errors: [] };
    for (const repo of repos) {
      try {
        const counts = await this.refreshRepo(
          workspaceId,
          repo,
          installations.filter((i) => i.repo === repo),
        );
        result.imported += counts.imported;
        if (counts.unstored > 0) {
          result.errors.push({ repo, message: `${counts.unstored} CI run(s) could not be stored; they are retried on the next refresh.` });
        }
        this.deps.log.info(
          { repo, found: counts.found, imported: counts.imported, skipped: counts.skipped },
          'ci: refreshed',
        );
      } catch (err) {
        const message = githubErrorText(err);
        result.errors.push({ repo, message });
        this.deps.log.warn({ repo, error: message }, 'ci: refresh failed');
      }
    }
    return result;
  }

  // ---------------------------------------------------------------- internals

  /** Validate the request and build the files; touches no GitHub. */
  private async plan(workspaceId: string, agentId: string, input: CiPreviewInput & { workflow?: string }) {
    const bundle = await this.deps.agents.getAgent(workspaceId, agentId);
    if (!bundle) throw new NotFoundError('Agent not found');
    const repo = await this.deps.store.findRepo(workspaceId, input.repo);
    if (!repo) throw new NotFoundError('Repo not found');
    if (bundle.agent.provider !== 'openrouter') {
      throw new ValidationError('CI export supports only agents that use the openrouter provider.');
    }
    const runner = await this.deps.readRunner();
    if (runner === null) {
      throw new ValidationError('The CI runner is not built. Run `npm run build` in agent-runner/.');
    }

    const installed = await this.deps.store.listInstallations(workspaceId, { repo: repo.fullName });
    const slug =
      installed.find((i) => i.agentId === agentId)?.slug ?? slugify(bundle.agent.name, bundle.agent.id, 'agent');
    const version = installed.reduce((max, i) => Math.max(max, i.workflowVersion), 0) + 1;
    const workflow =
      input.workflow ?? renderWorkflow({ version, triggers: input.triggers, postAs: input.post_as });
    return { repo, slug, version, files: buildFiles({ bundle, agentSlug: slug, workflow, runner }) };
  }

  /** One commit on the CI branch plus its PR; adds to an open PR, else restarts the branch. */
  private async openPr(github: GitHubClient, repo: CiRepo, slug: string, files: ExportFile[]): Promise<string> {
    const ref = repoRef(repo);
    const openPr = await github.findOpenPr(ref, CI_BRANCH);
    const base = await github.defaultBranch(ref);
    await github.commitFiles(ref, {
      branch: CI_BRANCH,
      base,
      message: `Add DevDigest review agent ${slug}`,
      files: files.map((f) => ({ path: f.path, contents: f.contents })),
      reset: !openPr,
    });
    if (openPr) return openPr.url;
    const pr = await github.openPullRequest(ref, {
      title: 'Add DevDigest CI review',
      head: CI_BRANCH,
      base,
      body:
        `Adds the DevDigest review agent \`${slug}\`, its skills, the runner and a GitHub Actions workflow.\n\n` +
        'Before merging, add the `OPENROUTER_API_KEY` secret in Settings > Secrets and variables > Actions.',
    });
    return pr.url;
  }

  private async refreshRepo(
    workspaceId: string,
    fullName: string,
    installations: CiInstallationRecord[],
  ): Promise<{ found: number; imported: number; skipped: number; unstored: number }> {
    const github = await this.deps.github();
    const [owner, name] = fullName.split('/') as [string, string];
    const ref = { owner, name };
    const runs = await github.listWorkflowRuns(ref, WORKFLOW_FILE, RUNS_PER_REPO);
    const known = await this.deps.store.importedRunKeys(workspaceId, fullName);
    const todo = runs.filter(
      (r) =>
        !known.has(`${r.id}:${r.attempt}`) &&
        // The artifact of a fork's run is not ours: only runs of a branch of this repo count.
        r.headRepo?.toLowerCase() === fullName.toLowerCase() &&
        !SKIPPED_CONCLUSIONS.includes(r.conclusion ?? ''),
    );

    let imported = 0;
    let unstored = 0;
    for (const run of todo) {
      const rows = await this.rowsForRun(github, ref, fullName, run, installations);
      if (rows.length === 0) continue;
      try {
        imported += await this.deps.uow.run(async (tx) => {
          let n = 0;
          for (const row of rows) {
            if (await this.deps.store.insertCiRun(workspaceId, row, tx)) n += 1;
          }
          return n;
        });
      } catch (err) {
        // One run that cannot be stored must not block the others; it is retried next time.
        unstored += 1;
        this.deps.log.warn({ repo: fullName, runId: run.id, error: githubErrorText(err) }, 'ci: run not stored');
      }
    }
    return { found: runs.length, imported, skipped: runs.length - todo.length, unstored };
  }

  /** CI run rows of one Actions run: one per agent, or one failed row without an agent. */
  private async rowsForRun(
    github: GitHubClient,
    ref: RepoRef,
    fullName: string,
    run: WorkflowRunInfo,
    installations: CiInstallationRecord[],
  ): Promise<CiRunInsert[]> {
    const started = new Date(run.startedAt);
    const base = {
      repo: fullName,
      githubRunId: run.id,
      runAttempt: run.attempt,
      githubUrl: run.url,
      headSha: run.headSha,
      ranAt: Number.isNaN(started.getTime()) ? this.deps.now() : started,
    };
    const failedRow = (reason: string, prNumber: number | null): CiRunInsert => ({
      ...base,
      agentId: null,
      installationId: null,
      prNumber,
      agentSlug: '',
      verdict: null,
      failed: true,
      error: reason,
      findingsCount: null,
      costUsd: null,
      durationMs: null,
    });

    // A network error here is the repo's error: the run is retried on the next refresh.
    const download = await github.downloadRunArtifact(
      ref,
      run.id,
      `${ARTIFACT_PREFIX}${run.attempt}`,
      MAX_ARTIFACT_BYTES,
    );
    if (!download.ok) return [failedRow(ARTIFACT_FAILURE_REASON[download.reason], run.prNumber)];
    const parsed = parseArtifact(download.zip);
    if (!parsed.ok) return [failedRow(parsed.reason, run.prNumber)];

    const { artifact } = parsed;
    // Bind the result to the run it was downloaded from: an artifact copied from another
    // repo or another commit is refused, so a run is shown only with the code it reviewed.
    if (artifact.repository_id !== run.repoId || artifact.head_sha !== run.headSha) {
      return [failedRow(ARTIFACT_MISMATCH_REASON, run.prNumber)];
    }
    const prNumber = run.prNumber ?? artifact.pr_number;
    const rows: CiRunInsert[] = [];
    for (const entry of artifact.results) {
      const installation = installations.find((i) => i.slug === entry.agent);
      if (!installation) continue; // an agent that is not installed in this repo
      rows.push({
        ...base,
        agentId: installation.agentId,
        installationId: installation.id,
        prNumber,
        agentSlug: entry.agent,
        verdict: entry.verdict,
        failed: entry.status === 'failed',
        error: entry.status === 'failed' ? (entry.error ?? 'The CI runner reported a failure.') : null,
        findingsCount: entry.findings_count,
        costUsd: entry.cost_usd,
        durationMs: entry.duration_ms,
      });
    }
    return rows;
  }
}
