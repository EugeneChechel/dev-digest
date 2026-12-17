// Covers (SPEC-23, run executor pre-work failure path and observability):
//   - S23 AC-14: diff load fails → every run still `running` is failed with the same reason; a run cancelled meanwhile stays cancelled
//   - S23 AC-14 / AC-45: the log is stored as a trace for each run BEFORE its status is set
//   - S23 NFR-5: one start line (id, PR, agent count) and one settled line whose counts come from stored rows
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import { RunBus } from '../src/platform/sse.js';

const MULTI_ID = 'multi-1';

function harness() {
  const bus = new RunBus();
  const order: string[] = [];
  const completed: { runId: string; status: string; error: string | null }[] = [];
  // Persistence boundary: only what the failure path touches.
  const repo = {
    getPrFiles: async () => {
      throw new Error('pr_files unavailable');
    },
    saveRunTrace: async (runId: string) => {
      order.push(`trace:${runId}`);
    },
    completeAgentRun: async (runId: string, p: { status: string; error: string | null }) => {
      order.push(`status:${runId}`);
      completed.push({ runId, status: p.status, error: p.error });
      return true;
    },
    multiAgentMembers: async () =>
      completed.map((c) => ({ status: c.status, durationMs: 0, costUsd: null })),
  };
  const container = {
    runBus: bus,
    git: {
      diff: async () => {
        throw new Error('git unavailable');
      },
    },
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const executor = new ReviewRunExecutor(container as never, repo as never, {} as never);
  const agent = (name: string) => ({ id: `id-${name}`, name, version: 1, provider: 'openai', model: 'm', systemPrompt: 's' });
  const jobs = [
    { agent: agent('A') as never, runId: 'run-a' },
    { agent: agent('B') as never, runId: 'run-b' },
  ];
  const pull = { id: 'pr-1', number: 482, repoId: 'repo-1', base: 'main', headSha: 'abc' } as never;
  const repoRow = { owner: 'acme', name: 'payments-api' } as never;
  return { bus, order, completed, logger, executor, jobs, pull, repoRow };
}

describe('ReviewRunExecutor pre-work failure', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('S23 AC-14 / AC-45 / NFR-5: a diff failure fails every running run with one reason, keeps a cancelled run cancelled, stores traces first, logs start and settle', async () => {
    const h = harness();
    // the user cancelled run B while the shared diff step was still running
    h.bus.cancel('run-b');

    await h.executor.executeRuns('ws', h.pull, h.repoRow, h.jobs, h.logger, MULTI_ID);

    const a = h.completed.find((c) => c.runId === 'run-a')!;
    // the running run is failed with the diff error
    expect([a.status, a.error]).toEqual(['failed', 'Failed to load PR diff: pr_files unavailable']);
    // the cancelled run is not overwritten with failed
    expect(h.completed.find((c) => c.runId === 'run-b')!.status).toBe('cancelled');
    // for each run the trace is stored before the final status
    expect(h.order.indexOf('trace:run-a')).toBeLessThan(h.order.indexOf('status:run-a'));
    expect(h.order.indexOf('trace:run-b')).toBeLessThan(h.order.indexOf('status:run-b'));

    const lines = h.logger.info.mock.calls.map(([obj, msg]) => [msg, obj] as const);
    const started = lines.find(([m]) => m === 'review: multi-agent run started');
    // the start line carries the multi-agent run id, PR id and agent count
    expect(started?.[1]).toMatchObject({ multiAgentRunId: MULTI_ID, prId: 'pr-1', agents: 2 });
    const settled = lines.find(([m]) => m === 'review: multi-agent run settled');
    // the settled line counts statuses of the stored rows
    expect(settled?.[1]).toMatchObject({ multiAgentRunId: MULTI_ID, done: 0, failed: 1, cancelled: 1 });
  });
});
