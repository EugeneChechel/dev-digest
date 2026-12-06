/**
 * T5 — OnboardingService with an in-memory store, a fake facade and MockLLMProvider.
 * Counts provider requests: 1 on the call path (incl. failures), 0 on every skeleton
 * path and in GET (SPEC-15 AC-14, AC-16, AC-18…AC-22, AC-43, AC-44, AC-55…AC-66, AC-72…AC-75).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import { GENERATION_TIMEOUT_MS } from '../src/modules/onboarding/constants.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ConfigError } from '../src/platform/errors.js';
import { StructuredOutputError } from '../src/platform/structured.js';
import type { OnboardingStore } from '../src/modules/onboarding/ports.js';
import type {
  ClaimResult,
  FinishInput,
  IndexSnapshotView,
  StoredOnboardingRow,
} from '../src/modules/onboarding/types.js';

const REPO = 'repo-1';
const WS = 'ws-1';

/** In-memory store with the same conditional semantics as the SQL claim/finish. */
class MemStore implements OnboardingStore {
  row: StoredOnboardingRow | undefined;
  async find(): Promise<StoredOnboardingRow | undefined> {
    return this.row;
  }
  async claim(repoId: string, genId: string, now: Date, staleBefore: Date): Promise<ClaimResult> {
    const r = this.row;
    const live = r && r.generationState === 'generating' && r.generationStartedAt && (r.generationJobStartedAt ?? r.generationStartedAt)! >= staleBefore;
    if (live) return { claimed: false, current: r };
    this.row = {
      repoId,
      json: r?.json ?? null,
      generationState: 'generating',
      generationId: genId,
      generationStartedAt: now,
      generationJobStartedAt: null,
      generationReasons: [],
    };
    return { claimed: true, current: this.row };
  }
  async restart(_repoId: string, genId: string, now: Date, windowMs: number): Promise<boolean> {
    const r = this.row;
    if (!r || r.generationState !== 'generating' || r.generationId !== genId) return false;
    const base = r.generationJobStartedAt ?? r.generationStartedAt;
    if (!base || base.getTime() <= now.getTime() - windowMs) return false;
    this.row = { ...r, generationJobStartedAt: now };
    return true;
  }
  async finish(_repoId: string, genId: string, notBefore: Date, input: FinishInput): Promise<boolean> {
    const r = this.row;
    if (!r || r.generationState !== 'generating' || r.generationId !== genId) return false;
    const base = r.generationJobStartedAt ?? r.generationStartedAt;
    if (!base || base < notBefore) return false;
    this.row = {
      ...r,
      json: 'tourJson' in input ? input.tourJson : r.json,
      generationState: input.state,
      generationReasons: input.reasons,
    };
    return true;
  }
}

const file = (path: string, rank: number, importedBy = 0, imports = 0) => ({ path, rank, hotness: 0, importedBy, imports });

function snapshot(over: Partial<IndexSnapshotView> = {}): IndexSnapshotView {
  return {
    enabled: true,
    state: { status: 'full', filesIndexed: 2, lastIndexedSha: 'sha1' },
    repoFacts: {
      packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [{ name: 'dev', command: 'vite' }],
      composeFile: null, composeServices: [], envKeys: [], envFile: null, makeTargets: [], languages: [{ language: 'TypeScript', files: 2 }],
      readmeExcerpt: null, sourceFiles: { indexed: 2, total: 2 },
    },
    files: [file('src/a.ts', 2, 1, 1), file('src/b.ts', 1, 0, 1)],
    edges: [{ from: 'src/b.ts', to: 'src/a.ts' }],
    fileFacts: [{ path: 'src/a.ts', endpoints: ['GET /a'], crons: [] }],
    repoMap: 'src/a.ts',
    ...over,
  };
}

const validText = {
  architecture_narrative: 'A small app.',
  critical_path_lines: [{ path: 'src/a.ts', line: 'Serves /a' }],
  reading_path_lines: [{ path: 'src/a.ts', why: 'Core module' }, { path: 'src/ghost.ts', why: 'invented' }],
  first_tasks: [{ title: 'Add test', scope: 'src/a.ts', difficulty: 'Low', description: 'Cover a.' }],
};

interface Harness {
  svc: OnboardingService;
  store: MemStore;
  llm: MockLLMProvider;
  logs: { obj: Record<string, unknown>; msg?: string }[];
  enqueued: unknown[];
  clock: { t: number };
  setSnapshot: (s: IndexSnapshotView | (() => never)) => void;
  setIndexSha: (s: string) => void;
}

function harness(opts: { llm?: MockLLMProvider; noKey?: boolean; enqueueFails?: boolean } = {}): Harness {
  const store = new MemStore();
  const llm = opts.llm ?? new MockLLMProvider('openai', { structured: validText });
  const logs: Harness['logs'] = [];
  const enqueued: unknown[] = [];
  const clock = { t: 1_000_000 };
  let snap: IndexSnapshotView | (() => never) = snapshot();
  let indexSha = 'sha1';
  const svc = new OnboardingService({
    store,
    repos: {
      repoCoords: async (ws, id) => {
        if (ws !== WS || id !== REPO) throw new Error('not found');
        return { id, owner: 'acme', name: 'app' };
      },
    },
    index: {
      getTourSnapshot: async () => (typeof snap === 'function' ? snap() : snap),
      getIndexState: async () => ({ lastIndexedSha: indexSha }),
    },
    llm: async () => {
      if (opts.noKey) throw new ConfigError('no key');
      return llm;
    },
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-x' }) as never,
    countTokens: (t) => Math.ceil(t.length / 4),
    systemPrompt: async () => 'You write tours.',
    jobs: {
      register: () => {},
      enqueue: async (_ws, _kind, payload) => {
        if (opts.enqueueFails) throw new Error('queue down');
        enqueued.push(payload);
      },
    },
    log: { info: (obj, msg) => logs.push({ obj: obj as Record<string, unknown>, msg }), warn: () => {} },
    now: () => clock.t,
    newId: (() => { let n = 0; return () => `gen-${++n}`; })(),
  });
  return { svc, store, llm, logs, enqueued, clock, setSnapshot: (s) => { snap = s; }, setIndexSha: (s) => { indexSha = s; } };
}

const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

/** POST then run the queued job, as the JobRunner would. */
async function generate(h: Harness): Promise<void> {
  await h.svc.startGeneration(WS, REPO);
  await h.svc.runGeneration(h.enqueued.at(-1) as never);
}

describe('OnboardingService', () => {
  let h: Harness;
  beforeEach(() => {
    h = harness();
  });

  it('full path: one model call with the fixed request parameters, grounded text, one info log, tour served by GET', async () => {
    await generate(h);
    const calls = structuredCalls(h.llm);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req).toMatchObject({ maxTokens: 2500, maxRetries: 0, transportRetries: 0 });
    expect((calls[0]!.req as { signal?: unknown }).signal).toBeInstanceOf(AbortSignal);

    const res = await h.svc.getTour(WS, REPO);
    expect(res.generation.state).toBe('idle');
    const tour = res.tour!;
    expect(tour.metadata).toMatchObject({ status: 'full', reasons: [], llm_calls: 1, tokens_in: 100, tokens_out: 50, cost_usd: 0.001 });
    expect(tour.architecture_overview.narrative).toBe('A small app.');
    expect(tour.guided_reading.map((r) => [r.path, r.why])).toEqual([['src/a.ts', 'Core module'], ['src/b.ts', null]]);
    expect(tour.first_tasks).toHaveLength(1);

    const infos = h.logs.filter((l) => l.msg === 'onboarding: generated');
    expect(infos).toHaveLength(1);
    expect(infos[0]!.obj).toMatchObject({
      repoId: REPO, status: 'full', outcome: 'stored', llmCalls: 1, provider: 'openai', model: 'gpt-x',
      tokensIn: 100, tokensOut: 50, indexedSha: 'sha1', truncated: false,
    });
    expect(Object.keys(infos[0]!.obj)).toEqual(
      expect.arrayContaining(['repoId', 'status', 'reasons', 'outcome', 'llmCalls', 'provider', 'model', 'tokensIn', 'tokensOut', 'costUsd', 'durationMs', 'indexedSha', 'factsTokens', 'truncated']),
    );
  });

  it('GET makes no model call, no job and no write (AC-14)', async () => {
    const before = JSON.stringify(h.store.row ?? null);
    await h.svc.getTour(WS, REPO);
    expect(h.llm.calls).toHaveLength(0);
    expect(h.enqueued).toHaveLength(0);
    expect(JSON.stringify(h.store.row ?? null)).toBe(before);
  });

  it.each([
    ['flag_off', () => snapshot({ enabled: false })],
    ['no_index', () => snapshot({ state: null })], // no index row: no_index, not index_failed
    ['index_failed', () => snapshot({ state: { status: 'degraded', filesIndexed: 0, lastIndexedSha: 'x' } })],
  ])('skeleton %s: 0 model calls, one log', async (reason, make) => {
    h.setSnapshot(make());
    await generate(h);
    expect(h.llm.calls).toHaveLength(0);
    const tour = (await h.svc.getTour(WS, REPO)).tour!;
    expect(tour.metadata).toMatchObject({ status: 'skeleton', llm_calls: 0 });
    expect(tour.metadata.reasons[0]).toBe(reason);
    expect(tour.first_tasks).toEqual([]);
    expect(h.logs.filter((l) => l.msg === 'onboarding: generated')).toHaveLength(1);
  });

  it('no API key: skeleton no_api_key and 0 calls', async () => {
    const nk = harness({ noKey: true });
    await generate(nk);
    expect(nk.llm.calls).toHaveLength(0);
    expect((await nk.svc.getTour(WS, REPO)).tour!.metadata).toMatchObject({ status: 'skeleton', reasons: ['no_api_key'], llm_calls: 0 });
  });

  it('model error and invalid output: skeleton with exactly 1 call, no retry (AC-44, AC-55, AC-56)', async () => {
    const failing = harness({ llm: new MockLLMProvider('openai', { structuredError: new Error('503') }) });
    await generate(failing);
    expect(structuredCalls(failing.llm)).toHaveLength(1);
    expect((await failing.svc.getTour(WS, REPO)).tour!.metadata).toMatchObject({ status: 'skeleton', reasons: ['model_failed'], llm_calls: 1, tokens_in: 0, cost_usd: null });

    const bad = harness({ llm: new MockLLMProvider('openai', { structuredError: new StructuredOutputError('bad', '{') }) });
    await generate(bad);
    expect(structuredCalls(bad.llm)).toHaveLength(1);
    expect((await bad.svc.getTour(WS, REPO)).tour!.metadata.reasons).toEqual(['model_output_invalid']);

    const tooLong = harness({ llm: new MockLLMProvider('openai', { structured: { ...validText, architecture_narrative: 'x'.repeat(2001) } }) });
    await generate(tooLong);
    expect(structuredCalls(tooLong.llm)).toHaveLength(1);
    expect((await tooLong.svc.getTour(WS, REPO)).tour!.metadata.reasons).toEqual(['model_output_invalid']);
  });

  it('a failed Regenerate keeps the stored full tour and reports failed with the reasons (AC-20, AC-21)', async () => {
    await generate(h);
    const full = (await h.svc.getTour(WS, REPO)).tour!;
    h.llm.calls.length = 0;
    (h.llm as unknown as { opts: { structuredError?: unknown } }).opts.structuredError = new Error('boom');
    h.clock.t += 1000;
    await generate(h);
    const res = await h.svc.getTour(WS, REPO);
    expect(res.tour).toEqual(full);
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['model_failed'] });
    expect(h.logs.at(-1)!.obj).toMatchObject({ outcome: 'kept_previous', llmCalls: 1 });
  });

  it('a second POST during a generation joins it: one job, same started_at (AC-16)', async () => {
    const a = await h.svc.startGeneration(WS, REPO);
    h.clock.t += 5000;
    const b = await h.svc.startGeneration(WS, REPO);
    expect(a.generation.state).toBe('generating');
    expect(b.generation).toEqual(a.generation);
    expect(h.enqueued).toHaveLength(1);
  });

  it('a job whose claim is older than 120 s or belongs to another generation makes 0 calls and logs discarded (AC-22, AC-75)', async () => {
    await h.svc.startGeneration(WS, REPO);
    const payload = h.enqueued[0] as never;
    h.clock.t += GENERATION_TIMEOUT_MS + 1;
    await h.svc.runGeneration(payload);
    expect(h.llm.calls).toHaveLength(0);
    expect(h.logs.at(-1)!.obj).toMatchObject({ outcome: 'discarded', llmCalls: 0 });
    // GET reads the expired claim as failed / generation_timeout; no tour is stored
    const res = await h.svc.getTour(WS, REPO);
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['generation_timeout'] });
    expect(res.tour).toBeNull();

    // a replaced generation: stale job id
    const h2 = harness();
    await h2.svc.startGeneration(WS, REPO);
    await h2.svc.runGeneration({ workspaceId: WS, repoId: REPO, generationId: 'someone-else' });
    expect(h2.llm.calls).toHaveLength(0);
    expect(h2.logs.at(-1)!.obj).toMatchObject({ outcome: 'discarded' });
  });

  it('enqueue failure: the slot is released, a discarded entry is logged and the error is rethrown', async () => {
    const e = harness({ enqueueFails: true });
    await expect(e.svc.startGeneration(WS, REPO)).rejects.toThrow('queue down');
    expect(e.store.row!.generationState).toBe('failed');
    expect(e.logs).toHaveLength(1);
    expect(e.logs[0]!.obj).toMatchObject({ outcome: 'discarded', llmCalls: 0 });
  });

  it('an unexpected exception inside the job never escapes and still writes exactly one log without a call', async () => {
    await h.svc.startGeneration(WS, REPO);
    h.setSnapshot(() => { throw new Error('db exploded'); });
    await expect(h.svc.runGeneration(h.enqueued[0] as never)).resolves.toBeUndefined();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]!.obj).toMatchObject({ outcome: 'discarded', reasons: ['index_unreadable'], llmCalls: 0 }); // AC-77, AC-78
    expect(JSON.stringify(h.logs[0]!.obj)).not.toMatch(/\/Users|\/tmp|clone/i);
  });

  it('stale only by index SHA or generator version, never by model (AC-24, AC-25, AC-26)', async () => {
    await generate(h);
    expect((await h.svc.getTour(WS, REPO)).stale).toBe(false);
    h.setIndexSha('sha2');
    expect(await h.svc.getTour(WS, REPO)).toMatchObject({ stale: true, stale_reasons: ['index_moved'], index_sha: 'sha2' });
    h.setIndexSha('sha1');
    h.store.row = { ...h.store.row!, json: { ...(h.store.row!.json as object), metadata: { ...(h.store.row!.json as { metadata: object }).metadata, generator_version: 0, model: 'other/model' } } };
    expect((await h.svc.getTour(WS, REPO)).stale_reasons).toEqual(['generator_changed']);
  });

  it('a stored tour in an old format reads as tour: null (AC-27)', async () => {
    await h.svc.startGeneration(WS, REPO);
    h.store.row = { ...h.store.row!, json: { sections: [] } };
    expect((await h.svc.getTour(WS, REPO)).tour).toBeNull();
  });
});
