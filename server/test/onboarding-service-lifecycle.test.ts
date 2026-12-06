/**
 * OnboardingService — fix round 1 behaviours and verifier gaps (SPEC-15 AC-33, AC-73,
 * CR-1 restart, CR-2 reasons on keep, CR-4 timeout finish, CR-5 snapshot failure).
 * In-memory store with the same conditional semantics as SQL, MockLLMProvider, injected clock.
 */
import { describe, it, expect } from 'vitest';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import { GENERATION_TIMEOUT_MS, MODEL_TIMEOUT_MS } from '../src/modules/onboarding/constants.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import type { OnboardingStore } from '../src/modules/onboarding/ports.js';
import type { ClaimResult, FinishInput, IndexSnapshotView, StoredOnboardingRow } from '../src/modules/onboarding/types.js';

const REPO = 'repo-1';
const WS = 'ws-1';

class MemStore implements OnboardingStore {
  row: StoredOnboardingRow | undefined;
  async find() {
    return this.row;
  }
  async claim(repoId: string, genId: string, now: Date, staleBefore: Date): Promise<ClaimResult> {
    const r = this.row;
    const live = r && r.generationState === 'generating' && r.generationStartedAt && (r.generationJobStartedAt ?? r.generationStartedAt)! >= staleBefore;
    if (live) return { claimed: false, current: r };
    this.row = { repoId, json: r?.json ?? null, generationState: 'generating', generationId: genId, generationStartedAt: now, generationJobStartedAt: null, generationReasons: [] };
    return { claimed: true, current: this.row };
  }
  async restart(_r: string, genId: string, now: Date, windowMs: number) {
    const r = this.row;
    if (!r || r.generationState !== 'generating' || r.generationId !== genId) return false;
    const base = r.generationJobStartedAt ?? r.generationStartedAt;
    if (!base || base.getTime() <= now.getTime() - windowMs) return false;
    this.row = { ...r, generationJobStartedAt: now };
    return true;
  }
  async finish(_r: string, genId: string, notBefore: Date, input: FinishInput) {
    const r = this.row;
    if (!r || r.generationState !== 'generating' || r.generationId !== genId) return false;
    const base = r.generationJobStartedAt ?? r.generationStartedAt;
    if (!base || base < notBefore) return false;
    this.row = { ...r, json: 'tourJson' in input ? input.tourJson : r.json, generationState: input.state, generationReasons: input.reasons };
    return true;
  }
}

const file = (path: string, rank: number) => ({ path, rank, hotness: 0, importedBy: 1, imports: 1 });

function snapshot(over: Partial<IndexSnapshotView> = {}): IndexSnapshotView {
  return {
    enabled: true,
    state: { status: 'full', filesIndexed: 2, lastIndexedSha: 'sha1' },
    repoFacts: {
      packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [], composeFile: null, composeServices: [], envKeys: [], envFile: null,
      makeTargets: [], languages: [{ language: 'TypeScript', files: 2 }], readmeExcerpt: null, sourceFiles: { indexed: 2, total: 2 },
    },
    files: [file('src/a.ts', 2), file('src/b.ts', 1)],
    edges: [], fileFacts: [], repoMap: 'src/a.ts',
    ...over,
  };
}

const text = {
  architecture_narrative: 'A small app.',
  critical_path_lines: [],
  reading_path_lines: [{ path: 'src/a.ts', why: 'core' }],
  first_tasks: [],
};

function harness(opts: { costUsd?: number | null; onSystemPrompt?: () => void } = {}) {
  const store = new MemStore();
  const llm = new MockLLMProvider('openai', { structured: text, ...(opts.costUsd !== undefined ? { costUsd: opts.costUsd } : {}) });
  const logs: Record<string, unknown>[] = [];
  const enqueued: unknown[] = [];
  const clock = { t: 1_000_000 };
  let snap: IndexSnapshotView | (() => never) = snapshot();
  const svc = new OnboardingService({
    store,
    repos: { repoCoords: async (_ws, id) => ({ id, owner: 'acme', name: 'app' }) },
    index: { getTourSnapshot: async () => (typeof snap === 'function' ? snap() : snap), getIndexState: async () => ({ lastIndexedSha: 'sha1' }) },
    llm: async () => llm,
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-x' }) as never,
    countTokens: (t) => Math.ceil(t.length / 4),
    systemPrompt: async () => {
      opts.onSystemPrompt?.();
      return 'sys';
    },
    jobs: { register: () => {}, enqueue: async (_w, _k, p) => void enqueued.push(p) },
    log: { info: (o) => logs.push(o as Record<string, unknown>), warn: () => {} },
    now: () => clock.t,
    newId: (() => { let n = 0; return () => `gen-${++n}`; })(),
  });
  const run = async () => {
    await svc.startGeneration(WS, REPO);
    await svc.runGeneration(enqueued.at(-1) as never);
  };
  return { svc, store, llm, logs, enqueued, clock, run, setSnap: (s: IndexSnapshotView | (() => never)) => { snap = s; } };
}

const calls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

describe('metadata of a successful call', () => {
  it('unknown price → cost_usd null on a call that succeeded; hotness 0 → rank_signal import_graph (AC-73, AC-33)', async () => {
    const h = harness({ costUsd: null });
    await h.run();
    const tour = (await h.svc.getTour(WS, REPO)).tour!;
    expect(tour.metadata).toMatchObject({ status: 'full', llm_calls: 1, tokens_in: 100, cost_usd: null, rank_signal: 'import_graph' });
    expect(h.logs.at(-1)).toMatchObject({ costUsd: null, outcome: 'stored' });
  });
});

describe('deadline counts from the job start (CR-1)', () => {
  it('a job that starts 100 s after the POST still gets the full model window and a fresh deadline', async () => {
    const h = harness();
    await h.svc.startGeneration(WS, REPO);
    h.clock.t += 100_000; // queue was busy; still inside the claim window
    const jobStart = h.clock.t;
    await h.svc.runGeneration(h.enqueued[0] as never);
    expect(calls(h.llm)).toHaveLength(1);
    expect((calls(h.llm)[0]!.req as { timeoutMs: number }).timeoutMs).toBe(MODEL_TIMEOUT_MS);
    expect(h.store.row!.generationJobStartedAt!.getTime()).toBe(jobStart);
    expect(h.logs.at(-1)).toMatchObject({ outcome: 'stored' });
  });

  it('a job whose claim was replaced by a newer generation makes no model call', async () => {
    const h = harness();
    await h.svc.startGeneration(WS, REPO);
    const stale = h.enqueued[0] as never;
    h.clock.t += GENERATION_TIMEOUT_MS + 1; // first claim expired
    await h.svc.startGeneration(WS, REPO); // gen-2 takes the slot
    await h.svc.runGeneration(stale);
    expect(h.llm.calls).toHaveLength(0);
    expect(h.logs.at(-1)).toMatchObject({ outcome: 'discarded', llmCalls: 0 });
    expect(h.store.row!.generationId).toBe('gen-2');
  });
});

describe('no time left for the model (CR-4)', () => {
  it('finishes failed with generation_timeout instead of leaving the claim hanging, without a call', async () => {
    const ref: { h?: ReturnType<typeof harness> } = {};
    const h = harness({ onSystemPrompt: () => { ref.h!.clock.t += 119_000; } });
    ref.h = h;
    await h.run();
    expect(h.llm.calls).toHaveLength(0);
    const res = await h.svc.getTour(WS, REPO);
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['generation_timeout'] });
    expect(res.tour).toBeNull();
    expect(h.store.row!.generationState).toBe('failed');
  });
});

describe('a failed regenerate keeps the stored tour', () => {
  it('reports only the failure cause, not the partial index reasons (CR-2)', async () => {
    const h = harness();
    await h.run();
    const full = (await h.svc.getTour(WS, REPO)).tour!;
    // index is now bounded (would add index_bounded) and the model fails
    const s = snapshot();
    h.setSnap({ ...s, repoFacts: { ...s.repoFacts!, sourceFiles: { indexed: 1, total: 5 } } });
    (h.llm as unknown as { opts: { structuredError?: unknown } }).opts.structuredError = new Error('boom');
    h.clock.t += 1000;
    await h.run();
    const res = await h.svc.getTour(WS, REPO);
    expect(res.tour).toEqual(full);
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['model_failed'] });
  });

  it('a snapshot read failure fails the generation, keeps the previous tour and makes no call (CR-5)', async () => {
    const h = harness();
    await h.run();
    const full = (await h.svc.getTour(WS, REPO)).tour!;
    h.llm.calls.length = 0;
    h.setSnap(() => { throw new Error('db down'); });
    h.clock.t += 1000;
    await h.run();
    const res = await h.svc.getTour(WS, REPO);
    expect(res.tour).toEqual(full);
    expect(res.generation).toMatchObject({ state: 'failed', reasons: ['index_unreadable'] }); // AC-77
    expect(h.llm.calls).toHaveLength(0);
    expect(h.logs.at(-1)).toMatchObject({ outcome: 'discarded', reasons: ['index_unreadable'], llmCalls: 0 });
  });
});
