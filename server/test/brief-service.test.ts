/**
 * T5 — BriefService with an in-memory store, MockLLMProvider, MockGitHubClient and fake
 * intent/blast readers. Counts provider requests and checks the single generation log
 * (SPEC-17 AC-8, AC-36, AC-37, AC-39…AC-42, AC-44…AC-46, AC-59, AC-61, AC-63, AC-64; NFR-2, NFR-5).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PrBriefRecord, type PrDetail } from '@devdigest/shared';
import { BriefService, type BriefServiceDeps } from '../src/modules/brief/service.js';
import { BRIEF_GENERATOR_VERSION } from '../src/modules/brief/constants.js';
import type { BriefStore } from '../src/modules/brief/ports.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { AppError, ConfigError, NotFoundError } from '../src/platform/errors.js';
import { StructuredOutputError } from '../src/platform/structured.js';
import { extractClosingRefs, stripNonProse } from '../src/modules/intent/domain/refs.js';
import { blastResponse, intentRecord } from './helpers/brief-fixtures.js';

const WS = 'ws-1';
const PR = 'pr-1';
const REPO = { id: 'repo-1', owner: 'acme', name: 'payments-api' };
const TEMPLATE = readFileSync(fileURLToPath(new URL('../src/prompts/brief.system.md', import.meta.url)), 'utf8');

const GOOD_OUTPUT = {
  summary: 'Adds rate limiting to public endpoints.',
  risks: [
    { kind: 'config', title: 'Hardcoded key', explanation: 'A key is in config.', severity: 'high', file_refs: ['src/config.ts'] },
    { kind: 'api', title: 'Invented', explanation: 'x', severity: 'low', file_refs: ['src/ghost.ts'] },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 11, reason: 'literal key' },
    { file: 'src/config.ts', line: 99, reason: 'outside the hunk' },
  ],
};

class MemStore implements BriefStore {
  row: unknown;
  saves = 0;
  saveResult = true;
  async find() {
    return this.row;
  }
  async save(_prId: string, record: PrBriefRecord) {
    this.saves += 1;
    if (this.saveResult) this.row = record;
    return this.saveResult;
  }
}

async function make(opts: {
  detail?: Partial<PrDetail>;
  llm?: MockLLMProvider;
  llmError?: unknown;
  github?: MockGitHubClient;
  intentThrows?: boolean;
  blastThrows?: boolean;
  store?: MemStore;
} = {}) {
  const github = opts.github ?? new MockGitHubClient();
  const detail = await github.getPullRequest(REPO, 482);
  const full: PrDetail = { ...detail, ...opts.detail };
  const llm = opts.llm ?? new MockLLMProvider('openai', { structured: GOOD_OUTPUT });
  const store = opts.store ?? new MemStore();
  const infos: { obj: Record<string, unknown>; msg?: string }[] = [];
  const warns: unknown[] = [];
  const spies = {
    intent: vi.fn(async () => {
      if (opts.intentThrows) throw new Error('boom');
      return { intent: intentRecord() };
    }),
    blast: vi.fn(async () => {
      if (opts.blastThrows) throw new Error('boom');
      return blastResponse();
    }),
    githubFactory: vi.fn(async () => github),
    llmFactory: vi.fn(async () => {
      if (opts.llmError) throw opts.llmError;
      return llm;
    }),
  };
  const deps: BriefServiceDeps = {
    store,
    prs: { persistedDetail: async () => ({ detail: full, repo: REPO }) },
    intent: { getForPull: spies.intent },
    blast: { forPull: spies.blast },
    github: spies.githubFactory,
    closingRefs: (prose, repo) => extractClosingRefs(stripNonProse(prose), repo),
    classifyRole: () => 'core',
    contextDocs: null,
    llm: spies.llmFactory,
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-4.1' }),
    countTokens: (s) => Math.ceil(s.length / 4),
    systemPrompt: async () => TEMPLATE,
    log: {
      info: (obj, msg) => void infos.push({ obj: obj as Record<string, unknown>, msg }),
      warn: (obj) => void warns.push(obj),
    },
  };
  return { service: new BriefService(deps), store, llm, github, spies, infos, warns };
}

const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');
const rejection = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as AppError;

afterEach(() => vi.useRealTimers());

describe('BriefService.generate — the model call', () => {
  it('sends exactly one request with no retries, 1,500 output tokens and a 60 s timeout, then stores the brief', async () => {
    const { service, llm, store, infos } = await make();
    const { brief } = await service.generate(WS, PR);

    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({
      model: 'gpt-4.1',
      maxRetries: 0,
      transportRetries: 0,
      maxTokens: 1500,
      timeoutMs: 60000,
    });
    expect(store.saves).toBe(1);
    expect(PrBriefRecord.safeParse(store.row).success).toBe(true);
    expect(brief).toMatchObject({
      metadata: { llm_calls: 1, head_sha: 'a1b2c3d4', generator_version: BRIEF_GENERATOR_VERSION, cost_usd: 0.001 },
    });
    expect(infos).toHaveLength(1);
    expect(infos[0]!.msg).toBe('brief: generated');
  });

  it('grounds the output: invented path and out-of-hunk line are dropped and counted in metadata and log', async () => {
    const { service, infos } = await make();
    const { brief } = await service.generate(WS, PR);
    expect(brief!.risks.map((r) => r.title)).toEqual(['Hardcoded key']);
    expect(brief!.review_focus).toEqual([{ file: 'src/config.ts', line: 11, reason: 'literal key' }]);
    expect(brief!.metadata.dropped).toEqual({ risks: 1, review_focus: 1 });
    expect(infos[0]!.obj).toMatchObject({ dropped_risks: 1, dropped_focus: 1, outcome: 'stored' });
  });

  it('an unpriced model stores cost_usd: null', async () => {
    const llm = new MockLLMProvider('openai', { structured: GOOD_OUTPUT, costUsd: null });
    const { service } = await make({ llm });
    expect((await service.generate(WS, PR)).brief!.metadata.cost_usd).toBeNull();
  });

  it('a provider error → 502 brief_model_failed, one request, nothing replaced, llm_calls 1 in the log', async () => {
    const llm = new MockLLMProvider('openai', { structuredError: new Error('network down') });
    const store = new MemStore();
    store.row = 'previous';
    const { service, infos } = await make({ llm, store });
    const err = await rejection(service.generate(WS, PR));
    expect(err).toMatchObject({ code: 'brief_model_failed', statusCode: 502 });
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(store.row).toBe('previous');
    expect(infos).toHaveLength(1);
    expect(infos[0]!.obj).toMatchObject({ outcome: 'failed', llm_calls: 1, error_code: 'brief_model_failed' });
  });

  it('a StructuredOutputError and a length-limit breach → 502 brief_model_output_invalid, one request each', async () => {
    const bad = new MockLLMProvider('openai', { structuredError: new StructuredOutputError('not json', '{') });
    const a = await make({ llm: bad });
    expect(await rejection(a.service.generate(WS, PR))).toMatchObject({ code: 'brief_model_output_invalid', statusCode: 502 });
    expect(structuredCalls(bad)).toHaveLength(1);

    const long = new MockLLMProvider('openai', { structured: { ...GOOD_OUTPUT, summary: 'x'.repeat(601) } });
    const b = await make({ llm: long });
    expect(await rejection(b.service.generate(WS, PR))).toMatchObject({ code: 'brief_model_output_invalid' });
    expect(structuredCalls(long)).toHaveLength(1);
    expect(b.store.saves).toBe(0);
  });

  it('no answer within 60 s → 502 brief_model_failed and no second request', async () => {
    vi.useFakeTimers();
    const llm = new MockLLMProvider('openai', { structured: GOOD_OUTPUT, gate: new Promise(() => {}) });
    const { service } = await make({ llm });
    const p = rejection(service.generate(WS, PR));
    await vi.advanceTimersByTimeAsync(60_001);
    expect(await p).toMatchObject({ code: 'brief_model_failed', statusCode: 502 });
    expect(structuredCalls(llm)).toHaveLength(1);
  });
});

describe('BriefService.generate — paths with no model call', () => {
  it('no API key → 400 no_api_key with the provider, and no GitHub, intent, blast or model call', async () => {
    const github = new MockGitHubClient();
    const getIssue = vi.spyOn(github, 'getIssue');
    const { service, spies, llm, infos } = await make({ github, llmError: new ConfigError('OPENAI_API_KEY is not configured') });
    const err = await rejection(service.generate(WS, PR));
    expect(err).toMatchObject({ code: 'no_api_key', statusCode: 400 });
    expect(JSON.stringify(err.details ?? err)).toContain('openai');
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(spies.githubFactory).not.toHaveBeenCalled();
    expect(spies.intent).not.toHaveBeenCalled();
    expect(spies.blast).not.toHaveBeenCalled();
    expect(getIssue).not.toHaveBeenCalled();
    expect(infos[0]!.obj).toMatchObject({ llm_calls: 0, outcome: 'failed', error_code: 'no_api_key' });
  });

  it('a PR without changed files → 422 brief_no_files and no calls at all', async () => {
    const { service, spies, llm } = await make({ detail: { files: [] } });
    expect(await rejection(service.generate(WS, PR))).toMatchObject({ code: 'brief_no_files', statusCode: 422 });
    expect(spies.llmFactory).not.toHaveBeenCalled();
    expect(spies.intent).not.toHaveBeenCalled();
    expect(structuredCalls(llm)).toHaveLength(0);
  });
});

describe('BriefService.generate — inputs', () => {
  it('without intent, blast, issue and specs the brief is still generated and says what is missing', async () => {
    const github = new MockGitHubClient();
    vi.spyOn(github, 'listClosingIssueNumbers').mockRejectedValue(new Error('gh down'));
    const { service, infos } = await make({ github, intentThrows: true, blastThrows: true, detail: { body: 'Fixes #5' } });
    const { brief } = await service.generate(WS, PR);
    const by = Object.fromEntries(brief!.inputs.map((i) => [i.name, i]));
    expect(brief!.inputs).toHaveLength(7);
    expect(by.intent).toMatchObject({ status: 'missing', reason: 'not_derived' });
    expect(by.blast).toMatchObject({ status: 'missing', reason: 'index_failed' });
    expect(by.specs).toMatchObject({ status: 'missing', reason: 'not_available' });
    expect(by.title!.status).toBe('used');
    expect(by.files!.status).toBe('used');
    expect(infos[0]!.obj.missing_inputs).toEqual(expect.arrayContaining(['intent', 'blast', 'specs']));
  });

  it('the linked issue comes from a closing keyword in prose; the same keyword in a code block is ignored', async () => {
    const gh1 = new MockGitHubClient();
    const getIssue1 = vi.spyOn(gh1, 'getIssue');
    const a = await make({ github: gh1, detail: { body: 'Closes #471.' } });
    const r1 = await a.service.generate(WS, PR);
    expect(getIssue1).toHaveBeenCalledWith(expect.anything(), 471);
    expect(r1.brief!.inputs.find((i) => i.name === 'linked_issue')!.status).toBe('used');

    const gh2 = new MockGitHubClient({ closingIssues: [] });
    const getIssue2 = vi.spyOn(gh2, 'getIssue');
    const b = await make({ github: gh2, detail: { body: '```\nCloses #471\n```' } });
    const r2 = await b.service.generate(WS, PR);
    expect(getIssue2).not.toHaveBeenCalled();
    expect(r2.brief!.inputs.find((i) => i.name === 'linked_issue')).toMatchObject({ status: 'missing', reason: 'none_found' });
  });

  it('PR text goes to the model but never into the log; the log carries no path or secret', async () => {
    const { service, infos, llm } = await make({
      detail: { body: 'DESC-SECRET-TEXT with ghp_tokenvalue' },
    });
    await service.generate(WS, PR);
    const logged = JSON.stringify(infos);
    expect(logged).not.toContain('DESC-SECRET-TEXT');
    expect(logged).not.toContain('ghp_tokenvalue');
    expect(logged).not.toContain('src/config.ts');
    expect(logged).not.toMatch(/\/Users\/|\/home\/|\/tmp\//);
    const sent = JSON.stringify((structuredCalls(llm)[0]!.req as { messages: unknown }).messages);
    expect(sent).toContain('DESC-SECRET-TEXT');
    // No diff body line reaches the model.
    expect(sent).not.toContain('sk_live_xxx');
  });
});

describe('BriefService.generate — concurrency and deletion', () => {
  it('a second POST for the same PR while one runs → 409 brief_generating without another model request', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const llm = new MockLLMProvider('openai', { structured: GOOD_OUTPUT, gate });
    const { service } = await make({ llm });
    const first = service.generate(WS, PR);
    await vi.waitFor(() => expect(structuredCalls(llm)).toHaveLength(1));

    expect(await rejection(service.generate(WS, PR))).toMatchObject({ code: 'brief_generating', statusCode: 409 });
    expect(structuredCalls(llm)).toHaveLength(1);

    release();
    await expect(first).resolves.toBeTruthy();
    // The flag is released: a new generation is accepted.
    await expect(service.generate(WS, PR)).resolves.toBeTruthy();
  });

  it('the PR deleted mid-generation (save → false): NotFound, outcome discarded, one info log, no warning/error log', async () => {
    const store = new MemStore();
    store.saveResult = false;
    const { service, infos, warns } = await make({ store });
    const err = await service.generate(WS, PR).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(infos).toHaveLength(1);
    expect(infos[0]!.obj).toMatchObject({ outcome: 'discarded', llm_calls: 1 });
    expect(warns).toHaveLength(0);
  });
});

describe('BriefService.getBrief', () => {
  it('never calls a model, GitHub, intent or blast; a stored brief of another head is returned stale', async () => {
    const m = await make();
    await m.service.generate(WS, PR);
    const callsBefore = structuredCalls(m.llm).length;
    m.spies.intent.mockClear();
    m.spies.githubFactory.mockClear();
    const r = await m.service.getBrief(WS, PR);
    expect(r.brief!.metadata.stale).toBe(false);
    expect(structuredCalls(m.llm)).toHaveLength(callsBefore);
    expect(m.spies.intent).not.toHaveBeenCalled();
    expect(m.spies.githubFactory).not.toHaveBeenCalled();

    const moved = await make({ detail: { head_sha: 'newsha' }, store: m.store });
    const stale = await moved.service.getBrief(WS, PR);
    expect(stale.brief!.metadata).toMatchObject({ stale: true, stale_reasons: ['head_moved'] });
  });

  it('no stored brief → { brief: null }', async () => {
    const { service } = await make();
    expect(await service.getBrief(WS, PR)).toEqual({ brief: null });
  });
});
