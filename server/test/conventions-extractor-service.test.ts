/**
 * ConventionsExtractorService with an in-memory store, MockLLMProvider and MockGitClient.
 * Counts model requests and checks the single scan log (SPEC-19 AC-8…AC-18, AC-30, AC-31,
 * AC-47…AC-57, AC-63, AC-65…AC-68; NFR-2, NFR-6).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ConventionCandidateStatus, Skill } from '@devdigest/shared';
import {
  ConventionsExtractorService,
  type ConventionsExtractorDeps,
} from '../src/modules/conventions/extractor-service.js';
import type { ConventionsStore } from '../src/modules/conventions/ports.js';
import { emptyDropCounts } from '../src/modules/conventions/domain/grounding.js';
import type {
  CandidateChanges,
  CandidateRecord,
  GroundedCandidate,
  ScanFinish,
  ScanRecord,
} from '../src/modules/conventions/types.js';
import { MockGitClient, MockLLMProvider, MockUnitOfWork } from '../src/adapters/mocks.js';
import { AppError, ConfigError, NotFoundError } from '../src/platform/errors.js';
import { StructuredOutputError } from '../src/platform/structured.js';

const WS = 'ws-1';
const REPO = { id: 'repo-1', owner: 'acme', name: 'conv-api' };
const NOW = Date.parse('2026-12-10T10:00:00Z');
const FILES = {
  'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
  'src/a.ts': 'export const x = 1;\nexport const y = 2;\n',
};

class MemStore implements ConventionsStore {
  candidates: CandidateRecord[] = [];
  scans: ScanRecord[] = [];
  completes = 0;
  fails = 0;
  completeResult = true;
  skillLinks: { ids: string[]; skillId: string }[] = [];
  private seq = 0;

  async listCandidates() {
    return [...this.candidates];
  }
  async findCandidate(_r: string, id: string) {
    return this.candidates.find((c) => c.id === id);
  }
  async updateCandidate(_r: string, id: string, ch: CandidateChanges) {
    const c = this.candidates.find((x) => x.id === id);
    if (!c) return undefined;
    Object.assign(c, ch);
    return c;
  }
  async bulkSetStatus(_r: string, from: ConventionCandidateStatus, to: ConventionCandidateStatus, o?: { onlyWithoutSkill?: boolean }) {
    for (const c of this.candidates) if (c.status === from && !(o?.onlyWithoutSkill && c.skill)) c.status = to;
  }
  async knownRules() {
    return this.candidates
      .filter((c) => c.status !== 'pending')
      .map((c) => ({
        rule: c.rule,
        confidence: c.confidence,
        evidencePath: c.evidencePath,
        evidenceStartLine: c.evidenceStartLine,
        evidenceEndLine: c.evidenceEndLine,
      }));
  }
  async findAccepted(_r: string, ids: string[]) {
    return this.candidates.filter((c) => ids.includes(c.id) && c.status === 'accepted');
  }
  async setSkill(_r: string, ids: string[], skillId: string) {
    this.skillLinks.push({ ids, skillId });
    for (const c of this.candidates) if (ids.includes(c.id)) c.skill = { id: skillId, name: 'linked' };
  }
  async latestScan() {
    return this.scans[this.scans.length - 1];
  }
  async lastDoneSha() {
    return [...this.scans].reverse().find((s) => s.status === 'done')?.sha ?? null;
  }
  async claimScan(input: { provider: string | null; model: string | null }, now: Date) {
    const live = this.scans.find((s) => s.status === 'running');
    if (live) return { running: live };
    const row: ScanRecord = {
      id: `scan-${++this.seq}`,
      status: 'running',
      startedAt: now,
      finishedAt: null,
      sha: null,
      sampledFiles: 0,
      skippedFiles: 0,
      indexStatus: null,
      proposed: 0,
      kept: 0,
      dropped: emptyDropCounts(),
      error: null,
      provider: input.provider,
      model: input.model,
      llmCalls: 0,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: null,
    };
    this.scans.push(row);
    return { claimed: row };
  }
  async completeScan(scanId: string, f: ScanFinish, kept: GroundedCandidate[]) {
    this.completes += 1;
    if (!this.completeResult) return false;
    const scan = this.scans.find((s) => s.id === scanId)!;
    Object.assign(scan, f);
    this.candidates = [
      ...this.candidates.filter((c) => c.status !== 'pending'),
      ...kept.map((k, i) => ({
        id: `new-${scanId}-${i}`,
        repoId: REPO.id,
        rule: k.rule,
        category: k.category,
        evidencePath: k.evidencePath,
        evidenceStartLine: k.evidenceStartLine,
        evidenceEndLine: k.evidenceEndLine,
        evidenceSnippet: k.evidenceSnippet,
        confidence: k.confidence,
        status: 'pending' as const,
        edited: false,
        skill: null,
      })),
    ];
    return true;
  }
  async failScan(scanId: string, f: ScanFinish) {
    this.fails += 1;
    Object.assign(this.scans.find((s) => s.id === scanId)!, f);
    return true;
  }
}

const candidate = (over: Partial<CandidateRecord> = {}): CandidateRecord => ({
  id: 'c1',
  repoId: REPO.id,
  rule: 'Old rule',
  category: 'general',
  evidencePath: 'src/old.ts',
  evidenceStartLine: 1,
  evidenceEndLine: 1,
  evidenceSnippet: 'x',
  confidence: 0.5,
  status: 'pending',
  edited: false,
  skill: null,
  ...over,
});

const GOOD = {
  candidates: [
    { rule: 'Use named exports', category: 'Exports', evidence_path: 'src/a.ts', evidence_snippet: 'export const x = 1;', confidence: 0.9 },
    { rule: 'Invented', category: 'x', evidence_path: 'src/ghost.ts', evidence_snippet: 'nope', confidence: 0.8 },
  ],
};

function make(opts: {
  llm?: MockLLMProvider;
  llmError?: unknown;
  files?: Record<string, string>;
  cloneError?: boolean;
  store?: MemStore;
  samples?: string[];
} = {}) {
  const store = opts.store ?? new MemStore();
  const llm = opts.llm ?? new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: GOOD } });
  const git = new MockGitClient({ files: opts.files ?? FILES });
  if (opts.cloneError) git.currentHead = async () => { throw new Error('ENOENT /Users/secret/clone'); };
  const infos: { obj: Record<string, unknown>; msg?: string }[] = [];
  const uow = new MockUnitOfWork();
  const created: { input: Record<string, unknown>; tx: unknown }[] = [];
  const deps: ConventionsExtractorDeps = {
    store,
    repos: { repoCoords: async (_w, id) => { if (id !== REPO.id) throw new NotFoundError('Repo not found'); return REPO; } },
    index: {
      getIndexState: async () => ({ status: 'full', lastIndexedSha: 'a1b2c3d4' }),
      getConventionSamples: async () => opts.samples ?? ['src/a.ts'],
    },
    clone: git,
    skills: {
      createExtracted: async (_w, input, tx) => {
        created.push({ input, tx });
        return { id: 'skill-1', name: input.name, source: 'extracted', enabled: input.enabled } as unknown as Skill;
      },
    },
    llm: async () => {
      if (opts.llmError) throw opts.llmError;
      return llm;
    },
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-5.4' }),
    systemPrompt: async () => 'SYSTEM',
    uow,
    log: { info: (obj, msg) => void infos.push({ obj: obj as Record<string, unknown>, msg }) },
    now: () => NOW,
  };
  return { service: new ConventionsExtractorService(deps), store, llm, infos, uow, created };
}

const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');
const rejection = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as AppError;

afterEach(() => vi.useRealTimers());

describe('ConventionsExtractorService.extract — the model call', () => {
  it('sends exactly one request (no retries, 8000 tokens, 60 s), stores grounded pending candidates and logs once without text or paths', async () => {
    const { service, llm, store, infos } = make();
    store.candidates = [candidate({ id: 'acc', status: 'accepted', rule: 'Already accepted rule' })];
    const res = await service.extract(WS, REPO.id);

    const calls = structuredCalls(llm);
    // one request with the pinned limits
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({
      model: 'gpt-5.4',
      schemaName: 'ConventionExtraction',
      maxTokens: 8000,
      timeoutMs: 60000,
      maxRetries: 0,
      transportRetries: 0,
    });
    // the stored decision goes back to the model as a known rule, the file text as untrusted data
    const user = (calls[0]!.req as { messages: { content: string }[] }).messages[1]!.content;
    expect(user).toContain('Already accepted rule');
    expect(user).toContain('<untrusted source="file:src/a.ts">');
    // only the grounded candidate is stored; the accepted one is untouched
    expect(res.candidates.map((c) => [c.rule, c.status])).toEqual([
      ['Already accepted rule', 'accepted'],
      ['Use named exports', 'pending'],
    ]);
    expect(res.scan).toMatchObject({ status: 'done', proposed: 2, kept: 1, llm_calls: 1, dropped: { path_not_sampled: 1 } });
    // exactly one log entry, with counts but no rule text, snippet or file path
    expect(infos).toHaveLength(1);
    expect(infos[0]!.msg).toBe('conventions: scanned');
    expect(infos[0]!.obj).toMatchObject({ outcome: 'done', llm_calls: 1, kept: 1, proposed: 2 });
    const logged = JSON.stringify(infos[0]!.obj);
    expect(logged).not.toContain('Use named exports');
    expect(logged).not.toContain('src/a.ts');
  });

  it.each([
    ['no API key', { llmError: new ConfigError('no key') }, 400, 'no_api_key'],
    ['clone unavailable', { cloneError: true }, 409, 'conventions_clone_unavailable'],
    ['nothing to scan', { files: {}, samples: [] as string[] }, 422, 'conventions_no_samples'],
  ])('%s: no model request, no scan row, outcome rejected_before_call', async (_n, opts, status, code) => {
    const { service, llm, store, infos } = make(opts);
    const err = await rejection(service.extract(WS, REPO.id));
    // the right status and code, and the model was never called
    expect(err).toMatchObject({ statusCode: status, code });
    expect(structuredCalls(llm)).toHaveLength(0);
    // a refusal before the call leaves no scan row behind
    expect(store.scans).toHaveLength(0);
    expect(infos).toHaveLength(1);
    expect(infos[0]!.obj).toMatchObject({ outcome: 'rejected_before_call', llm_calls: 0, error: code });
  });

  it('a clone error does not leak the adapter message (absolute path) to the client or the log', async () => {
    const { service, infos } = make({ cloneError: true });
    const err = await rejection(service.extract(WS, REPO.id));
    // only the service-owned message goes out
    expect(err.message).not.toContain('/Users/secret');
    expect(JSON.stringify(infos)).not.toContain('/Users/secret');
  });

  it('refuses while a live scan runs, without calling the model', async () => {
    const live = make();
    await live.store.claimScan({ provider: null, model: null }, new Date(NOW - 5_000));
    // a scan 5 s old blocks the new one
    const err = await rejection(live.service.extract(WS, REPO.id));
    expect(err).toMatchObject({ statusCode: 409, code: 'conventions_scan_running' });
    expect(structuredCalls(live.llm)).toHaveLength(0);
  });

  it('a model error is not retried: one request, scan failed, pending candidates untouched, 502 conventions_model_failed', async () => {
    const llm = new MockLLMProvider('openai', { structuredError: new Error('503 upstream') });
    const { service, store, infos } = make({ llm });
    store.candidates = [candidate()];
    const err = await rejection(service.extract(WS, REPO.id));
    // one request only
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(err).toMatchObject({ statusCode: 502, code: 'conventions_model_failed' });
    // the failed scan is recorded and the user's candidates survive
    expect(store.scans[0]).toMatchObject({ status: 'failed', error: 'conventions_model_failed' });
    expect(store.candidates.map((c) => c.id)).toEqual(['c1']);
    expect(infos[0]!.obj).toMatchObject({ outcome: 'failed', llm_calls: 1 });
    // the rolled-back write must not be logged as kept candidates
    expect(infos[0]!.obj).toMatchObject({ kept: 0, dropped: emptyDropCounts() });
    expect(store.scans[0]).toMatchObject({ kept: 0 });
  });

  it('a deadlock (40P01) while storing repeats only the write: one model call, the scan ends done', async () => {
    const { service, store, llm } = make();
    const real = store.completeScan.bind(store);
    let tries = 0;
    store.completeScan = async (...args: Parameters<typeof real>) => {
      if (++tries === 1) throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
      return real(...args);
    };
    await service.extract(WS, REPO.id);
    // the paid model call is not repeated
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(tries).toBe(2);
    expect(store.scans[0]!.status).toBe('done');
  });

  it('a deadlock that keeps happening fails the scan after three attempts', async () => {
    const { service, store } = make();
    let tries = 0;
    store.completeScan = async () => {
      tries++;
      throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
    };
    const err = await rejection(service.extract(WS, REPO.id));
    // bounded retry, then the original error reaches the caller and the scan is closed as failed
    expect(tries).toBe(3);
    expect(err.message).toBe('deadlock detected');
    expect(store.scans[0]!.status).toBe('failed');
  });

  it('a malformed model answer is conventions_model_output_invalid and is not retried', async () => {
    const llm = new MockLLMProvider('openai', { structuredError: new StructuredOutputError('bad json', '{') });
    const { service } = make({ llm });
    const err = await rejection(service.extract(WS, REPO.id));
    // schema failure maps to its own code, still one request
    expect(err).toMatchObject({ statusCode: 502, code: 'conventions_model_output_invalid' });
    expect(structuredCalls(llm)).toHaveLength(1);
  });

  it('an output over the limits is invalid as a whole and stores nothing', async () => {
    const tooLong = { candidates: [{ ...GOOD.candidates[0]!, rule: 'x'.repeat(501) }] };
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: tooLong } });
    const { service, store } = make({ llm });
    const err = await rejection(service.extract(WS, REPO.id));
    // limit breach → invalid output, no replacement
    expect(err.code).toBe('conventions_model_output_invalid');
    expect(store.completes).toBe(0);
    expect(store.scans[0]!.status).toBe('failed');
  });

  it('a model that never answers is abandoned after 60 s with one request', async () => {
    vi.useFakeTimers();
    const llm = new MockLLMProvider('openai', { gate: new Promise(() => {}) });
    const { service, store } = make({ llm });
    const pending = rejection(service.extract(WS, REPO.id));
    await vi.advanceTimersByTimeAsync(60_001);
    const err = await pending;
    // timeout is a model failure, not a retry
    expect(err.code).toBe('conventions_model_failed');
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(store.scans[0]!.status).toBe('failed');
  });

  it('a scan whose claim was reaped before the result is stored answers 409 scan_interrupted and changes no candidates', async () => {
    const { service, store } = make();
    store.completeResult = false;
    store.candidates = [candidate()];
    const err = await rejection(service.extract(WS, REPO.id));
    // the late result is discarded
    expect(err).toMatchObject({ statusCode: 409, code: 'scan_interrupted' });
    expect(store.candidates.map((c) => c.id)).toEqual(['c1']);
  });

  it('a write error after the model answered fails the scan with a code, logs outcome failed with llm_calls 1 and reaches the caller (AC-18, AC-63)', async () => {
    const { service, store, infos } = make();
    store.completeScan = async () => {
      throw new Error('db down');
    };
    const err = await rejection(service.extract(WS, REPO.id));
    // the original error is not replaced by a generic one
    expect(err.message).toBe('db down');
    // the scan row is closed as failed (not left running) with a code, never the raw message
    expect(store.fails).toBe(1);
    expect(store.scans[0]).toMatchObject({ status: 'failed', error: 'internal' });
    expect(infos).toHaveLength(1);
    expect(infos[0]!.obj).toMatchObject({ outcome: 'failed', llm_calls: 1 });
  });

  it('when failScan also throws, the original error still reaches the caller', async () => {
    const { service, store } = make();
    store.completeScan = async () => {
      throw new Error('db down');
    };
    store.failScan = async () => {
      throw new Error('second failure');
    };
    const err = await rejection(service.extract(WS, REPO.id));
    // the secondary failure must not hide the first
    expect(err.message).toBe('db down');
  });

  it('an unknown repo is 404 and logs nothing', async () => {
    const { service, infos } = make();
    const err = await rejection(service.extract(WS, 'other'));
    // workspace isolation
    expect(err.statusCode).toBe(404);
    expect(infos).toHaveLength(0);
  });
});

describe('ConventionsExtractorService.list', () => {
  it('reports stale when the index moved past the last done scan, without any model or git call', async () => {
    const { service, store, llm } = make();
    await service.extract(WS, REPO.id); // done scan with sha a1b2c3d4 (MockGitClient head)
    const before = llm.calls.length;
    expect((await service.list(WS, REPO.id)).stale).toBe(false);
    // the index now points at a newer commit
    store.scans[0]!.sha = 'old-sha';
    const res = await service.list(WS, REPO.id);
    expect(res.stale).toBe(true);
    // list never calls the model
    expect(llm.calls.length).toBe(before);
  });
});

describe('ConventionsExtractorService decisions', () => {
  it('editing the rule marks it edited and keeps status and skill; an unknown candidate is 404', async () => {
    const { service, store } = make();
    store.candidates = [candidate({ status: 'accepted', skill: { id: 's', name: 'n' } })];
    const dto = await service.updateCandidate(WS, REPO.id, 'c1', { rule: '  Better rule  ' });
    // trimmed, edited, still accepted and still in its skill
    expect(dto).toMatchObject({ rule: 'Better rule', edited: true, status: 'accepted', accepted: true, skill: { id: 's' } });
    const err = await rejection(service.updateCandidate(WS, REPO.id, 'missing', { status: 'rejected' }));
    expect(err.statusCode).toBe(404);
  });

  it('reset_accepted moves accepted candidates back to pending but leaves those already in a skill', async () => {
    const { service, store } = make();
    store.candidates = [
      candidate({ id: 'a', status: 'accepted' }),
      candidate({ id: 'b', status: 'accepted', skill: { id: 's', name: 'n' } }),
    ];
    const res = await service.bulk(WS, REPO.id, 'reset_accepted');
    // only the one outside a skill is reset
    expect(Object.fromEntries(res.candidates.map((c) => [c.id, c.status]))).toEqual({ a: 'pending', b: 'accepted' });
  });
});

describe('ConventionsExtractorService.createSkill', () => {
  const REQ = { name: 'repo-conventions', description: 'd', type: 'convention' as const, body: '# b', enabled: false };

  it('creates the skill and links only the accepted candidates inside one transaction, enabled exactly as requested', async () => {
    const { service, store, uow, created } = make();
    store.candidates = [
      candidate({ id: 'a', status: 'accepted', evidencePath: 'src/z.ts' }),
      candidate({ id: 'b', status: 'accepted', evidencePath: 'src/a.ts' }),
      candidate({ id: 'r', status: 'rejected' }),
    ];
    const skill = await service.createSkill(WS, REPO.id, { ...REQ, candidate_ids: ['a', 'b'] });
    // one uow run; the skill is written through the same tx handle the link uses
    expect(uow.runs).toBe(1);
    expect(created[0]!.tx).toBeDefined();
    expect(created[0]!.input).toMatchObject({ enabled: false, evidenceFiles: ['src/a.ts', 'src/z.ts'] });
    expect(skill.id).toBe('skill-1');
    // the rejected candidate was not linked
    expect(store.skillLinks).toEqual([{ ids: ['a', 'b'], skillId: 'skill-1' }]);
    expect(store.candidates.find((c) => c.id === 'r')!.skill).toBeNull();
  });

  it.each([
    ['an empty list', [] as string[]],
    ['a rejected candidate', ['a', 'r']],
    ['an unknown candidate', ['a', 'ghost']],
  ])('%s → 422 conventions_invalid_candidates and no skill is created', async (_n, ids) => {
    const { service, store, created } = make();
    store.candidates = [candidate({ id: 'a', status: 'accepted' }), candidate({ id: 'r', status: 'rejected' })];
    const err = await rejection(service.createSkill(WS, REPO.id, { ...REQ, candidate_ids: ids }));
    // the whole request is refused, nothing is half-written
    expect(err).toMatchObject({ statusCode: 422, code: 'conventions_invalid_candidates' });
    expect(created).toHaveLength(0);
    expect(store.skillLinks).toHaveLength(0);
  });
});

describe('ConventionsExtractorService.extract — decisions made while the model runs (F8)', () => {
  const gated = () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: GOOD }, gate });
    return { llm, release };
  };
  const proposedRule = candidate({ id: 'p1', rule: 'Use named exports', evidencePath: 'src/a.ts' });

  it('a rule accepted during the model call is not stored again as a pending duplicate', async () => {
    const { llm, release } = gated();
    const { service, store } = make({ llm });
    store.candidates = [proposedRule];
    const pending = service.extract(WS, REPO.id);
    await vi.waitFor(() => expect(structuredCalls(llm)).toHaveLength(1));
    // the user accepts the pending rule while the model is still answering
    await service.updateCandidate(WS, REPO.id, 'p1', { status: 'accepted' });
    release();
    await pending;
    // one candidate with that rule, still accepted
    const same = store.candidates.filter((c) => c.rule === 'Use named exports');
    expect(same.map((c) => c.status)).toEqual(['accepted']);
  });

  it('a rule undone from accepted to pending during the model call does not vanish', async () => {
    const { llm, release } = gated();
    const { service, store } = make({ llm });
    store.candidates = [candidate({ id: 'a1', rule: 'Use named exports', status: 'accepted', evidencePath: 'src/a.ts' })];
    const pending = service.extract(WS, REPO.id);
    await vi.waitFor(() => expect(structuredCalls(llm)).toHaveLength(1));
    // undo while scanning: the rule is pending again, so the replace must not lose it
    await service.bulk(WS, REPO.id, 'reset_accepted');
    release();
    await pending;
    const same = store.candidates.filter((c) => c.rule === 'Use named exports');
    expect(same.map((c) => c.status)).toEqual(['pending']);
  });
});
