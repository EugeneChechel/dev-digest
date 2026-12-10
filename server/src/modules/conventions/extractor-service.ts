import type {
  ConventionBulkAction,
  ConventionCandidate,
  ConventionCandidatePatch,
  ConventionCandidatesResponse,
  ConventionSkillRequest,
  FeatureModelChoice,
  LLMProvider,
  Provider,
  Skill,
} from '@devdigest/shared';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import {
  CONFIG_PATTERNS,
  MAX_OUTPUT_TOKENS,
  MAX_SAMPLE_FILES,
  MODEL_TIMEOUT_MS,
  SCAN_LOG_MESSAGE,
  SCAN_STALE_MS,
  SCHEMA_NAME,
  WRITE_DEADLOCK_ATTEMPTS,
} from './constants.js';
import { emptyDropCounts, groundCandidates } from './domain/grounding.js';
import { ConventionModelOutput, classifyModelError, validateModelOutput } from './domain/model-output.js';
import { buildConventionMessages } from './domain/prompt.js';
import { buildScanInput, pickKnownRules, planConfigFiles } from './domain/scan-input.js';
import { isStale, scanView, toCandidateDto, toScanDto } from './domain/status.js';
import type { CloneReader, ConventionIndexReader, ConventionsStore, RepoLookup, SkillWriter } from './ports.js';
import type { ScanFile } from './domain/scan-input.js';
import type { IndexView, ScanFinish, ScanOutcome, ScanRecord, RepoCoordsView } from './types.js';

/** Logging port (Fastify's pino satisfies it). */
export interface ConventionsLogger {
  info: (obj: unknown, msg?: string) => void;
}

/** Collaborators, injected by the composition root (OA-A2). */
export interface ConventionsExtractorDeps {
  store: ConventionsStore;
  repos: RepoLookup;
  index: ConventionIndexReader;
  clone: CloneReader;
  skills: SkillWriter;
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  systemPrompt: () => Promise<string>;
  uow: UnitOfWork;
  log: ConventionsLogger;
  now?: () => number;
}

/** Fields of the single `conventions: scanned` log entry. No file text, rule text or paths (AC-65, AC-66). */
interface ScanLog {
  repo_id: string;
  sha: string | null;
  outcome: ScanOutcome;
  error: string | null;
  sampled_files: number;
  skipped_files: number;
  proposed: number;
  kept: number;
  dropped: ReturnType<typeof emptyDropCounts>;
  provider: string | null;
  model: string | null;
  llm_calls: 0 | 1;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number | null;
  duration_ms: number;
}

/** Postgres deadlock_detected (40P01), also when a driver wraps it as `cause`. */
function isDeadlock(err: unknown): boolean {
  for (let e: unknown = err, i = 0; e && typeof e === 'object' && i < 4; i++) {
    if ((e as { code?: unknown }).code === '40P01') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Conventions extractor use cases. `list` and the decision methods never call a
 * model or git. `extract` makes one structured model request (no retry) outside any
 * transaction (OA-A3); single-flight lives in the database (`claimScan`).
 */
export class ConventionsExtractorService {
  constructor(private readonly deps: ConventionsExtractorDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** GET candidates: stored scan state, stale flag and candidates. 404 outside the workspace. */
  async list(workspaceId: string, repoId: string): Promise<ConventionCandidatesResponse> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    return this.view(repo);
  }

  /** POST extract: scan the repo and replace the pending candidates. */
  async extract(workspaceId: string, repoId: string): Promise<ConventionCandidatesResponse> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    const t0 = this.now();
    const log: ScanLog = {
      repo_id: repo.id,
      sha: null,
      outcome: 'rejected_before_call',
      error: null,
      sampled_files: 0,
      skipped_files: 0,
      proposed: 0,
      kept: 0,
      dropped: emptyDropCounts(),
      provider: null,
      model: null,
      llm_calls: 0,
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: null,
      duration_ms: 0,
    };
    try {
      await this.run(workspaceId, repo, log);
      log.outcome = 'done';
      return await this.view(repo);
    } catch (err) {
      log.error = err instanceof AppError ? err.code : 'internal';
      throw err;
    } finally {
      log.duration_ms = Math.max(0, this.now() - t0);
      this.deps.log.info(log, SCAN_LOG_MESSAGE);
    }
  }

  private async run(workspaceId: string, repo: RepoCoordsView, log: ScanLog): Promise<void> {
    const { store, clone } = this.deps;
    const ref = { owner: repo.owner, name: repo.name };

    // 1. A live scan blocks us before any other work.
    const latest = await store.latestScan(repo.id);
    if (latest && scanView(latest, this.now()).status === 'running') throw runningError();

    // 2. Model and key: no key means no git reads.
    const choice = await this.deps.resolveModel(workspaceId);
    log.provider = choice.provider;
    log.model = choice.model;
    let llm: LLMProvider;
    try {
      llm = await this.deps.llm(choice.provider);
    } catch (err) {
      if (err instanceof ConfigError) {
        throw new AppError('no_api_key', `No API key for ${choice.provider}`, 400, { provider: choice.provider });
      }
      throw err;
    }

    // 3. Clone head. The adapter message may carry an absolute path: never forward it (AC-65).
    let sha: string;
    try {
      sha = await clone.currentHead(ref);
    } catch {
      throw new AppError('conventions_clone_unavailable', 'The repository clone is not available.', 409);
    }
    log.sha = sha;

    // 4. Scan input chosen by code.
    let indexState: IndexView | null = null;
    try {
      indexState = await this.deps.index.getIndexState(repo.id);
    } catch {
      indexState = null;
    }
    const samples = await this.deps.index.getConventionSamples(repo.id, MAX_SAMPLE_FILES).catch(() => [] as string[]);
    const listed = await clone.listFiles(ref, [...CONFIG_PATTERNS]).catch(() => []);
    const plan = planConfigFiles(listed);
    const texts = new Map<string, string>();
    for (const path of new Set([...plan.toRead, ...samples.slice(0, MAX_SAMPLE_FILES)])) {
      try {
        texts.set(path, await clone.readFile(ref, path));
      } catch {
        // unreadable or outside the checkout: counted as skipped by buildScanInput
      }
    }
    const input = buildScanInput(plan.toRead, samples, texts);
    log.sampled_files = input.files.length;
    log.skipped_files = plan.skipped.length + input.skippedFiles;
    if (input.files.length === 0) {
      throw new AppError('conventions_no_samples', 'The repository has no files to scan.', 422);
    }

    const known = await store.knownRules(repo.id);
    const systemTemplate = await this.deps.systemPrompt();
    const messages = buildConventionMessages(systemTemplate, input.files, pickKnownRules(known));

    // 5. Single-flight claim in the database (its own short transaction, owned by this use case).
    const claim = await this.deps.uow.run((tx) =>
      store.claimScan(
        { workspaceId, repoId: repo.id, provider: choice.provider, model: choice.model },
        new Date(this.now()),
        new Date(this.now() - SCAN_STALE_MS),
        tx,
      ),
    );
    if ('running' in claim) throw runningError();
    const scanId = claim.claimed.id;

    const finish = (status: 'done' | 'failed', error: string | null): ScanFinish => ({
      status,
      finishedAt: new Date(this.now()),
      sha,
      sampledFiles: log.sampled_files,
      skippedFiles: log.skipped_files,
      indexStatus: indexState?.status ?? null,
      proposed: log.proposed,
      kept: log.kept,
      dropped: log.dropped,
      error,
      provider: choice.provider,
      model: choice.model,
      llmCalls: log.llm_calls,
      tokensIn: log.tokens_in,
      tokensOut: log.tokens_out,
      costUsd: log.cost_usd,
    });

    // Any error after the claim ends the scan as failed and still reaches the caller (AC-18, AC-63).
    try {
      await this.callAndStore({ repoId: repo.id, scanId, files: input.files, messages, choice, llm, log, finish });
    } catch (err) {
      log.outcome = 'failed';
      const code = err instanceof AppError ? err.code : 'internal';
      try {
        await store.failScan(scanId, finish('failed', code));
      } catch {
        // a failing failScan must not hide the original error
      }
      throw err;
    }
  }

  /** The model request (outside any transaction), then grounding and the atomic write. */
  private async callAndStore(a: {
    repoId: string;
    scanId: string;
    files: readonly ScanFile[];
    messages: ReturnType<typeof buildConventionMessages>;
    choice: FeatureModelChoice;
    llm: LLMProvider;
    log: ScanLog;
    finish: (status: 'done' | 'failed', error: string | null) => ScanFinish;
  }): Promise<void> {
    const { store } = this.deps;
    const { log, choice } = a;
    // A disconnect must not cancel the request.
    const controller = new AbortController();
    log.llm_calls = 1;
    let result: Awaited<ReturnType<LLMProvider['completeStructured']>>;
    try {
      result = await withTimeout(
        a.llm.completeStructured({
          model: choice.model,
          schema: ConventionModelOutput,
          schemaName: SCHEMA_NAME,
          messages: a.messages,
          temperature: 0,
          maxTokens: MAX_OUTPUT_TOKENS,
          timeoutMs: MODEL_TIMEOUT_MS,
          maxRetries: 0,
          transportRetries: 0,
          signal: controller.signal,
        }),
        MODEL_TIMEOUT_MS,
      );
    } catch (err) {
      controller.abort();
      throw new AppError(classifyModelError(err), 'The model did not return usable conventions.', 502);
    }
    log.tokens_in = result.tokensIn;
    log.tokens_out = result.tokensOut;
    log.cost_usd = result.costUsd ?? null;
    const output = result.data as ConventionModelOutput;
    log.proposed = output.candidates.length;
    if (!validateModelOutput(output).ok) {
      throw new AppError('conventions_model_output_invalid', 'The model output was invalid.', 502);
    }

    // Decisions may have changed during the scan: re-read the known rules inside the write
    // transaction (the repository locks the repo's candidates first) and ground against them.
    // A deadlock with a concurrent decision / skill write (Postgres 40P01) rolls the transaction
    // back, so it is repeated a few times; the paid model call is never repeated.
    let stored = false;
    for (let attempt = 1; ; attempt++) {
      try {
        stored = await this.deps.uow.run(async (tx) => {
          const known = await store.knownRules(a.repoId, tx);
          const grounded = groundCandidates(output, a.files, known);
          log.proposed = grounded.proposed;
          log.kept = grounded.kept.length;
          log.dropped = grounded.dropped;
          return store.completeScan(a.scanId, a.finish('done', null), grounded.kept, tx);
        });
        break;
      } catch (err) {
        // The write did not commit: the log must not claim what was never stored.
        log.kept = 0;
        log.dropped = emptyDropCounts();
        if (!isDeadlock(err) || attempt >= WRITE_DEADLOCK_ATTEMPTS) throw err;
      }
    }
    if (!stored) {
      log.kept = 0;
      log.dropped = emptyDropCounts();
    }
    if (!stored) throw new AppError('scan_interrupted', 'The scan was interrupted before its result was stored.', 409);
  }

  /** PATCH one candidate: status and/or rule. A rule edit marks it `edited` and keeps status and skill. */
  async updateCandidate(
    workspaceId: string,
    repoId: string,
    candidateId: string,
    patch: ConventionCandidatePatch,
  ): Promise<ConventionCandidate> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    const changes: { status?: ConventionCandidatePatch['status']; rule?: string; edited?: boolean } = {};
    if (patch.status !== undefined) changes.status = patch.status;
    if (patch.rule !== undefined) {
      changes.rule = patch.rule.trim();
      changes.edited = true;
    }
    const updated = await this.deps.store.updateCandidate(repo.id, candidateId, changes);
    if (!updated) throw new NotFoundError('Candidate not found');
    return toCandidateDto(updated);
  }

  /** Bulk decision over every candidate of the repo in one state. */
  async bulk(workspaceId: string, repoId: string, action: ConventionBulkAction): Promise<ConventionCandidatesResponse> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    if (action === 'accept_pending') await this.deps.store.bulkSetStatus(repo.id, 'pending', 'accepted');
    else if (action === 'reject_pending') await this.deps.store.bulkSetStatus(repo.id, 'pending', 'rejected');
    else await this.deps.store.bulkSetStatus(repo.id, 'accepted', 'pending', { onlyWithoutSkill: true });
    return this.view(repo);
  }

  /**
   * One skill from accepted candidates. Skill row, its snapshot and the candidate
   * links commit together. `enabled` comes only from the request (trusted instructions).
   */
  async createSkill(workspaceId: string, repoId: string, req: ConventionSkillRequest): Promise<Skill> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    const ids = [...new Set(req.candidate_ids)];
    if (ids.length === 0) throw invalidCandidates();
    return this.deps.uow.run(async (tx) => {
      const accepted = await this.deps.store.findAccepted(repo.id, ids, tx);
      if (accepted.length !== ids.length) throw invalidCandidates();
      const evidenceFiles = [...new Set(accepted.map((c) => c.evidencePath))].sort();
      const skill = await this.deps.skills.createExtracted(
        workspaceId,
        {
          name: req.name,
          description: req.description,
          type: req.type,
          body: req.body,
          enabled: req.enabled,
          evidenceFiles,
        },
        tx,
      );
      await this.deps.store.setSkill(repo.id, ids, skill.id, tx);
      return skill;
    });
  }

  private async view(repo: RepoCoordsView): Promise<ConventionCandidatesResponse> {
    const { store } = this.deps;
    const [latest, candidates, lastDoneSha, indexSha] = await Promise.all([
      store.latestScan(repo.id),
      store.listCandidates(repo.id),
      store.lastDoneSha(repo.id),
      this.deps.index
        .getIndexState(repo.id)
        .then((s) => s.lastIndexedSha)
        .catch(() => undefined),
    ]);
    const scan: ScanRecord | undefined = latest ? scanView(latest, this.now()) : undefined;
    return {
      repo_id: repo.id,
      full_name: `${repo.owner}/${repo.name}`,
      scan: scan ? toScanDto(scan) : null,
      stale: isStale(lastDoneSha, indexSha),
      candidates: candidates.map(toCandidateDto),
    };
  }
}

function runningError(): AppError {
  return new AppError('conventions_scan_running', 'A scan is already running for this repository.', 409);
}

function invalidCandidates(): AppError {
  return new AppError(
    'conventions_invalid_candidates',
    'Every listed candidate must be an accepted candidate of this repository.',
    422,
  );
}
