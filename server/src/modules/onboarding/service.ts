import { randomUUID } from 'node:crypto';
import {
  Onboarding,
  type ChatMessage,
  type FeatureModelChoice,
  type LLMProvider,
  type OnboardingGenerateResponse,
  type OnboardingReason,
  type OnboardingResponse,
  type Provider,
} from '@devdigest/shared';
import { ConfigError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import {
  GENERATION_TIMEOUT_MS,
  JOB_HANDLER_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  ONBOARDING_GENERATOR_VERSION,
  ONBOARDING_JOB_KIND,
} from './constants.js';
import { buildTourMessages, fitFactsToBudget } from './domain/prompt.js';
import { TourModelOutput, classifyModelError, mergeModelText, validateModelText } from './domain/model-output.js';
import {
  buildDeterministicSections,
  rankSignal,
  selectCriticalPaths,
  selectReadingPath,
} from './domain/sections.js';
import {
  decideOutcome,
  finalizeStatus,
  gateBeforeCall,
  generationView,
  ownsClaim,
  sourceCounts,
  staleReasons,
  stampedGeneratorVersion,
} from './domain/status.js';
import { currentIndexSha, effectiveModelTimeout, parseStoredTour } from './helpers.js';
import type { JobQueue, OnboardingStore, RepoLookup, TourIndexReader } from './ports.js';
import type { GenerationOutcome, GenerationPayload, OnboardingLogger } from './types.js';

/** Collaborators, injected by the composition root (OA-A2). */
export interface OnboardingServiceDeps {
  store: OnboardingStore;
  repos: RepoLookup;
  index: TourIndexReader;
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  countTokens: (text: string) => number;
  systemPrompt: () => Promise<string>;
  jobs: JobQueue;
  log: OnboardingLogger;
  now?: () => number;
  newId?: () => string;
}

/** Fields of the single `onboarding: generated` log entry. */
interface GenerationLog {
  repoId: string;
  status: string | null;
  reasons: OnboardingReason[];
  outcome: GenerationOutcome;
  llmCalls: 0 | 1;
  provider: string | null;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
  indexedSha: string | null;
  factsTokens: number;
  truncated: boolean;
}

/**
 * onboarding use cases. GET never calls a model and never writes. Generation is a
 * background job: one claim per repo, at most ONE model request per generation, a
 * deterministic skeleton whenever the index, key or model is unusable. `claim` and
 * `finish` are single conditional statements; the network call runs outside any
 * transaction (OA-A3).
 */
export class OnboardingService {
  constructor(private readonly deps: OnboardingServiceDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Register the background handler (called once by the routes plugin). */
  registerJobHandler(): void {
    this.deps.jobs.register(
      ONBOARDING_JOB_KIND,
      async (payload) => {
        await this.runGeneration(payload as GenerationPayload);
      },
      { timeoutMs: JOB_HANDLER_TIMEOUT_MS },
    );
  }

  /** GET: the stored tour, stale flags and generation state. No model call, no write. */
  async getTour(workspaceId: string, repoId: string): Promise<OnboardingResponse> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    const row = await this.deps.store.find(repo.id);
    const tour = parseStoredTour(row?.json);
    const state = await this.deps.index.getIndexState(repo.id);
    const indexSha = currentIndexSha(state.lastIndexedSha);
    const stale_reasons = staleReasons(tour, indexSha, ONBOARDING_GENERATOR_VERSION);
    return {
      tour,
      stale: stale_reasons.length > 0,
      stale_reasons,
      index_sha: indexSha,
      generation: generationView(row, this.now()),
    };
  }

  /** POST: take the generation slot and enqueue the job; a live generation is joined, not duplicated. */
  async startGeneration(workspaceId: string, repoId: string): Promise<OnboardingGenerateResponse> {
    const repo = await this.deps.repos.repoCoords(workspaceId, repoId);
    const generationId = (this.deps.newId ?? randomUUID)();
    const nowMs = this.now();
    const claim = await this.deps.store.claim(
      repo.id,
      generationId,
      new Date(nowMs),
      new Date(nowMs - GENERATION_TIMEOUT_MS),
    );
    if (!claim.claimed) return { generation: generationView(claim.current, nowMs) };

    try {
      await this.deps.jobs.enqueue(workspaceId, ONBOARDING_JOB_KIND, {
        workspaceId,
        repoId: repo.id,
        generationId,
      });
    } catch (err) {
      await this.deps.store
        .finish(repo.id, generationId, new Date(this.now() - GENERATION_TIMEOUT_MS), {
          state: 'failed',
          reasons: [],
        })
        .catch(() => false);
      this.deps.log.info(
        { ...emptyLog(repo.id), outcome: 'discarded', durationMs: Math.max(0, this.now() - nowMs) },
        'onboarding: generated',
      );
      throw err;
    }
    return { generation: generationView(claim.current, nowMs) };
  }

  /**
   * The job body. Never throws (the JobRunner would retry it): every path ends in
   * exactly one `onboarding: generated` log entry.
   */
  async runGeneration(payload: GenerationPayload): Promise<void> {
    const { workspaceId, repoId, generationId } = payload;
    const t0 = this.now();
    const log = emptyLog(repoId);
    try {
      await this.generate(workspaceId, repoId, generationId, log);
    } catch {
      log.outcome = 'discarded';
      try {
        await this.deps.store.finish(repoId, generationId, new Date(this.now() - GENERATION_TIMEOUT_MS), {
          state: 'failed',
          reasons: [],
        });
      } catch {
        // nothing more to do: the stale-claim rule frees the slot after 120 s
      }
    } finally {
      log.durationMs = Math.max(0, this.now() - t0);
      this.deps.log.info(log, 'onboarding: generated');
    }
  }

  private async generate(
    workspaceId: string,
    repoId: string,
    generationId: string,
    log: GenerationLog,
  ): Promise<void> {
    // 1. Is this still the live generation? A late or replaced job makes no call.
    const claimed = await this.deps.store.find(repoId);
    if (!ownsClaim(claimed, generationId, this.now())) return;
    // The deadline counts from the job's real start, not from the POST (the queue is shared).
    const startedAtMs = this.now();
    const restarted = await this.deps.store.restart(
      repoId,
      generationId,
      new Date(startedAtMs),
      GENERATION_TIMEOUT_MS,
    );
    if (!restarted) return;

    // 2. Facts, model choice, gate.
    let snapshot: Awaited<ReturnType<TourIndexReader['getTourSnapshot']>>;
    try {
      snapshot = await this.deps.index.getTourSnapshot(repoId);
    } catch {
      // An unreadable index is not a missing one: fail with a cause the client can render,
      // and keep the previous tour (no model call).
      await this.deps.store.finish(
        repoId,
        generationId,
        new Date(this.now() - GENERATION_TIMEOUT_MS),
        { state: 'failed', reasons: ['index_unreadable'] },
      );
      log.reasons = ['index_unreadable'];
      log.outcome = 'discarded'; // the cause stays in `reasons` (SPEC-15 log outcomes: stored | kept_previous | discarded)
      return;
    }
    const choice = await this.deps.resolveModel(workspaceId);
    log.provider = choice.provider;
    log.model = choice.model;
    log.indexedSha = snapshot.state?.lastIndexedSha ?? null;
    const gate = gateBeforeCall(snapshot);
    const critical = selectCriticalPaths(snapshot);
    const reading = selectReadingPath(snapshot.files);
    const sections = buildDeterministicSections(snapshot);

    let skeletonReason: OnboardingReason | null = gate.skeletonReason;
    let merged: ReturnType<typeof mergeModelText> | null = null;
    let tokensIn = 0;
    let tokensOut = 0;
    let costUsd: number | null = null;
    let truncated = false;

    // 3. The key: a missing key is a skeleton without a call.
    let llm: LLMProvider | null = null;
    if (!skeletonReason) {
      try {
        llm = await this.deps.llm(choice.provider);
      } catch (err) {
        if (!(err instanceof ConfigError)) throw err;
        skeletonReason = 'no_api_key';
      }
    }

    // 4. The one model call.
    if (!skeletonReason && llm) {
      const fitted = fitFactsToBudget(snapshot, { critical, reading }, this.deps.countTokens);
      log.factsTokens = fitted.factsTokens;
      truncated = fitted.truncated;
      const messages: ChatMessage[] = buildTourMessages(await this.deps.systemPrompt(), fitted.blocks);

      // Second claim check right before the call; the timeout never outlives the 120 s deadline.
      const recheck = await this.deps.store.find(repoId);
      const timeoutMs = effectiveModelTimeout(startedAtMs, this.now());
      if (!ownsClaim(recheck, generationId, this.now())) return;
      if (timeoutMs === null) {
        await this.deps.store.finish(
          repoId,
          generationId,
          new Date(this.now() - GENERATION_TIMEOUT_MS),
          { state: 'failed', reasons: ['generation_timeout'] },
        );
        log.reasons = ['generation_timeout'];
        log.outcome = 'discarded'; // the cause stays in `reasons` (SPEC-15 log outcomes: stored | kept_previous | discarded)
        return;
      }

      const controller = new AbortController();
      log.llmCalls = 1;
      try {
        const result = await withTimeout(
          llm.completeStructured({
            model: choice.model,
            schema: TourModelOutput,
            schemaName: 'OnboardingTourText',
            messages,
            temperature: 0,
            maxTokens: MAX_OUTPUT_TOKENS,
            timeoutMs,
            maxRetries: 0,
            transportRetries: 0,
            signal: controller.signal,
          }),
          timeoutMs,
        );
        tokensIn = result.tokensIn;
        tokensOut = result.tokensOut;
        costUsd = result.costUsd;
        if (validateModelText(result.data).ok) {
          merged = mergeModelText(result.data, {
            critical,
            reading,
            indexedPaths: snapshot.files.map((f) => f.path),
          });
        } else {
          skeletonReason = 'model_output_invalid';
        }
      } catch (err) {
        controller.abort();
        skeletonReason = classifyModelError(err);
      }
    }

    // 5. Assemble the tour.
    const final = finalizeStatus(skeletonReason, gate.partialReasons);
    const counts = sourceCounts(snapshot);
    const tour: Onboarding = {
      architecture_overview: {
        ...sections.architecture_overview,
        narrative: merged?.narrative ?? null,
      },
      critical_paths: merged ? merged.critical : sections.critical_paths,
      how_to_run: sections.how_to_run,
      guided_reading: merged ? merged.reading : sections.guided_reading,
      first_tasks: merged ? merged.tasks : [],
      metadata: {
        status: final.status,
        reasons: final.reasons,
        generated_at: new Date(this.now()).toISOString(),
        indexed_sha: snapshot.state?.lastIndexedSha ?? '',
        generator_version: stampedGeneratorVersion(snapshot.repoFacts, ONBOARDING_GENERATOR_VERSION),
        files_indexed: counts.indexed,
        files_total: counts.total,
        rank_signal: rankSignal(snapshot.files),
        truncated,
        provider: choice.provider,
        model: choice.model,
        llm_calls: log.llmCalls,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cost_usd: costUsd,
      },
    };
    const valid = Onboarding.parse(tour);
    Object.assign(log, {
      status: valid.metadata.status,
      reasons: valid.metadata.reasons,
      tokensIn,
      tokensOut,
      costUsd,
      truncated,
    });

    // 6. Persist: a skeleton never replaces a stored full or partial tour.
    const stored = parseStoredTour((await this.deps.store.find(repoId))?.json);
    const decision = decideOutcome(valid.metadata.status, stored?.metadata.status ?? null);
    const applied = await this.deps.store.finish(
      repoId,
      generationId,
      new Date(this.now() - GENERATION_TIMEOUT_MS),
      decision === 'store'
        ? { tourJson: valid, state: 'idle', reasons: [] }
        : // Kept tour: report only the failure cause. The partial reasons that ride along
          // (index_bounded, index_partial) describe counts the client cannot show for a failed run.
          { state: 'failed', reasons: valid.metadata.reasons.slice(0, 1) },
    );
    log.outcome = !applied ? 'discarded' : decision === 'store' ? 'stored' : 'kept_previous';
  }
}

function emptyLog(repoId: string): GenerationLog {
  return {
    repoId,
    status: null,
    reasons: [],
    outcome: 'discarded',
    llmCalls: 0,
    provider: null,
    model: null,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: null,
    durationMs: 0,
    indexedSha: null,
    factsTokens: 0,
    truncated: false,
  };
}
