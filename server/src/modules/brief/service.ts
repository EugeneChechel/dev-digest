import {
  PrBriefRecord,
  type BlastRadiusResponse,
  type BriefInput,
  type FeatureModelChoice,
  type LLMProvider,
  type PrBriefResponse,
  type PrFile,
  type PrIntentRecord,
  type Provider,
  type RepoRef,
} from '@devdigest/shared';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import {
  BRIEF_GENERATOR_VERSION,
  BRIEF_LOG_MESSAGE,
  MAX_OUTPUT_TOKENS,
  MODEL_TIMEOUT_MS,
} from './constants.js';
import { fileChangeStatus, newSideRanges } from './domain/files.js';
import { groundBrief } from './domain/grounding.js';
import {
  allowedRiskPaths,
  applyStatusPrecedence,
  blastInput,
  descriptionInput,
  intentInput,
  linkedIssueInput,
  pickLinkedIssue,
  specsInput,
  titleInput,
} from './domain/inputs.js';
import { BriefModelOutput, classifyModelError, validateModelOutput } from './domain/model-output.js';
import { fitBriefInput } from './domain/prompt.js';
import { parseStoredBrief, withStale } from './helpers.js';
import type {
  BlastReader,
  BriefStore,
  ContextDocsReader,
  IntentReader,
  IssueSource,
  PrSnapshotReader,
} from './ports.js';
import type { BriefFacts, BriefLogger, FileRole, FileRow, GenerationOutcome, IssueFacts } from './types.js';

/** Collaborators, injected by the composition root (OA-A2). */
export interface BriefServiceDeps {
  store: BriefStore;
  prs: PrSnapshotReader;
  intent: IntentReader;
  blast: BlastReader;
  github: () => Promise<IssueSource>;
  /** Same-repo closing issue numbers of PR prose (code blocks excluded by the root). */
  closingRefs: (prose: string, repo: RepoRef) => number[];
  classifyRole: (path: string) => FileRole;
  /** `null` until project context (SPEC-13) exists → input `specs` is `not_available`. */
  contextDocs: ContextDocsReader | null;
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  countTokens: (text: string) => number;
  systemPrompt: () => Promise<string>;
  log: BriefLogger;
  now?: () => number;
}

/** Fields of the single `brief: generated` log entry. No PR, issue or document text, no paths (AC-63, AC-64). */
interface GenerationLog {
  pr_id: string;
  head_sha: string;
  provider: string | null;
  model: string | null;
  llm_calls: 0 | 1;
  input_tokens: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number | null;
  truncated: boolean;
  missing_inputs: string[];
  dropped_risks: number;
  dropped_focus: number;
  outcome: GenerationOutcome;
  error_code: string | null;
  duration_ms: number;
}

/**
 * brief use cases. GET never calls a model or GitHub. POST is synchronous: one structured
 * model request (no retry), grounding, one upsert. The network calls run outside any
 * transaction (OA-A3); single-flight is an in-process set (A-4).
 */
export class BriefService {
  private readonly inFlight = new Set<string>();

  constructor(private readonly deps: BriefServiceDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** GET: the stored brief with stale flags, or `null`. */
  async getBrief(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const { detail } = await this.deps.prs.persistedDetail(workspaceId, prId);
    const record = parseStoredBrief(await this.deps.store.find(prId));
    return { brief: record ? withStale(record, detail.head_sha, BRIEF_GENERATOR_VERSION) : null };
  }

  /** POST: generate, replace the stored brief and return it. A failed generation keeps the stored one. */
  async generate(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const { detail, repo } = await this.deps.prs.persistedDetail(workspaceId, prId);
    if (detail.files.length === 0) {
      throw new AppError('brief_no_files', 'This PR has no changed files.', 422);
    }
    if (this.inFlight.has(prId)) {
      throw new AppError('brief_generating', 'A brief is already being generated for this PR.', 409);
    }
    this.inFlight.add(prId);

    const t0 = this.now();
    const log: GenerationLog = {
      pr_id: prId,
      head_sha: detail.head_sha,
      provider: null,
      model: null,
      llm_calls: 0,
      input_tokens: 0,
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: null,
      truncated: false,
      missing_inputs: [],
      dropped_risks: 0,
      dropped_focus: 0,
      outcome: 'failed',
      error_code: null,
      duration_ms: 0,
    };
    try {
      const brief = await this.run(workspaceId, prId, detail, repo, log);
      log.outcome = 'stored';
      return { brief };
    } catch (err) {
      if (log.outcome !== 'discarded') {
        log.outcome = 'failed';
        log.error_code = err instanceof AppError ? err.code : 'internal';
      }
      throw err;
    } finally {
      this.inFlight.delete(prId);
      log.duration_ms = Math.max(0, this.now() - t0);
      this.deps.log.info(log, BRIEF_LOG_MESSAGE);
    }
  }

  private async run(
    workspaceId: string,
    prId: string,
    detail: Awaited<ReturnType<PrSnapshotReader['persistedDetail']>>['detail'],
    repo: RepoRef & { id: string },
    log: GenerationLog,
  ): Promise<PrBriefRecord> {
    // 1. Model and key first: no key means no GitHub, intent or blast reads (Y-7).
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

    // 2. Inputs (network outside any transaction).
    const [intentRecord, blastResp, issue, specsDocs] = await Promise.all([
      this.readIntent(workspaceId, prId),
      this.readBlast(workspaceId, prId),
      this.readIssue(detail.title, detail.body ?? '', detail.number, repo),
      this.readSpecs(workspaceId, repo.id),
    ]);

    const rows = this.fileRows(detail.files);
    const titleIn = titleInput(detail.title);
    const descIn = descriptionInput(detail.body);
    const intentIn = intentInput(intentRecord);
    const blastIn = blastInput(blastResp);
    const issueIn = linkedIssueInput(issue);
    const specsIn = specsInput(specsDocs);

    const facts: BriefFacts = {
      title: detail.title,
      description: descIn.facts,
      issue: issueIn.facts,
      intent: intentIn.facts,
      blast: blastIn.facts,
      files: rows,
      specs: specsIn.facts ?? [],
    };
    const systemTemplate = await this.deps.systemPrompt();
    let fitted: ReturnType<typeof fitBriefInput>;
    try {
      fitted = fitBriefInput(facts, systemTemplate, this.deps.countTokens);
    } catch {
      throw new AppError('brief_model_failed', 'The brief input could not be fitted to the budget.', 502);
    }
    log.input_tokens = fitted.inputTokens;
    log.truncated = fitted.truncated;

    const raw: BriefInput[] = [
      titleIn.input,
      descIn.input,
      { name: 'files', status: 'used', reason: null, note: null },
      intentIn.input,
      blastIn.input,
      issueIn.input,
      specsIn.input,
    ];
    const inputs = raw.map((i) => applyStatusPrecedence(i, fitted.truncatedInputs.has(i.name)));
    log.missing_inputs = inputs.filter((i) => i.status === 'missing').map((i) => i.name);

    // 3. The one model request. The request signal is NOT linked: a disconnect must not cancel it (AC-60).
    const controller = new AbortController();
    log.llm_calls = 1;
    let result: Awaited<ReturnType<LLMProvider['completeStructured']>>;
    try {
      result = await withTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: BriefModelOutput,
          schemaName: 'PrBriefOutput',
          messages: fitted.messages,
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
      const code = classifyModelError(err);
      throw new AppError(code, 'The model did not return a usable brief.', 502);
    }
    log.tokens_in = result.tokensIn;
    log.tokens_out = result.tokensOut;
    log.cost_usd = result.costUsd ?? null;
    const output = result.data as BriefModelOutput;
    if (!validateModelOutput(output).ok) {
      throw new AppError('brief_model_output_invalid', 'The model output was invalid.', 502);
    }

    // 4. Ground and store.
    const focusRanges = new Map(rows.map((r) => [r.path, r.ranges] as const));
    const grounded = groundBrief(output, {
      allowedRiskPaths: allowedRiskPaths(detail.files, blastIn.facts && blastResp !== 'error' ? blastResp : null),
      focusRanges,
    });
    log.dropped_risks = grounded.dropped.risks;
    log.dropped_focus = grounded.dropped.review_focus;

    const record = PrBriefRecord.parse({
      summary: output.summary,
      risks: grounded.risks,
      review_focus: grounded.review_focus,
      inputs,
      metadata: {
        head_sha: detail.head_sha,
        generated_at: new Date(this.now()).toISOString(),
        generator_version: BRIEF_GENERATOR_VERSION,
        provider: choice.provider,
        model: choice.model,
        llm_calls: log.llm_calls,
        input_tokens: fitted.inputTokens,
        tokens_in: result.tokensIn,
        tokens_out: result.tokensOut,
        cost_usd: result.costUsd ?? null,
        truncated: fitted.truncated,
        dropped: grounded.dropped,
        stale: false,
        stale_reasons: [],
      },
    });
    const saved = await this.deps.store.save(prId, record);
    if (!saved) {
      log.outcome = 'discarded';
      throw new NotFoundError('Pull request not found');
    }
    return record;
  }

  private fileRows(files: readonly PrFile[]): FileRow[] {
    return files.map((f) => ({
      path: f.path,
      role: this.deps.classifyRole(f.path),
      status: fileChangeStatus(f),
      additions: f.additions,
      deletions: f.deletions,
      ranges: newSideRanges(f.patch),
    }));
  }

  private async readIntent(workspaceId: string, prId: string): Promise<PrIntentRecord | null> {
    try {
      return (await this.deps.intent.getForPull(workspaceId, prId)).intent;
    } catch {
      return null;
    }
  }

  private async readBlast(workspaceId: string, prId: string): Promise<BlastRadiusResponse | 'error'> {
    try {
      return await this.deps.blast.forPull(workspaceId, prId);
    } catch {
      return 'error';
    }
  }

  /** First linked issue (closing keywords in the text, then GitHub closing references). Any failure → unavailable. */
  private async readIssue(
    title: string,
    body: string,
    prNumber: number,
    repo: RepoRef,
  ): Promise<IssueFacts | 'none' | 'unavailable'> {
    try {
      const gh = await this.deps.github();
      const textRefs = this.deps.closingRefs(`${title}\n${body}`, repo);
      const graphqlRefs = textRefs.length > 0 ? [] : await gh.listClosingIssueNumbers(repo, prNumber);
      const n = pickLinkedIssue(textRefs, graphqlRefs);
      if (n === null) return 'none';
      const issue = await gh.getIssue(repo, n);
      return { number: issue.number, title: issue.title, body: issue.body ?? '' };
    } catch {
      return 'unavailable';
    }
  }

  private async readSpecs(workspaceId: string, repoId: string) {
    const reader = this.deps.contextDocs;
    if (!reader) return 'not_available' as const;
    try {
      return await reader.attachedDocs(workspaceId, repoId);
    } catch {
      return 'not_available' as const;
    }
  }
}
