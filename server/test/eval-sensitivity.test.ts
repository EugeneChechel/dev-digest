// Covers:
//   - the real runner + real reviewPullRequest + scorer turn a changed system prompt into different metrics
//   - the same prompt on the same 8-case dataset gives the same metrics (deterministic)
//   - a deliberately bad prompt has lower recall than the baseline prompt
//   - changed prompt keeps all findings grounded (citation pass rate stays 1) while recall drops
// The fake provider answers by the system prompt it receives; no real model, no network, no DB.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StructuredRequest, StructuredResult } from '@devdigest/shared';
import { MockLLMProvider, MockUnitOfWork } from '../src/adapters/mocks.js';
import { EvalRunner } from '../src/modules/evals/runner.js';
import type { EvalStore } from '../src/modules/evals/ports.js';
import type {
  CaseOutcome,
  CaseSnapshot,
  EvalRunRecord,
  RunFinish,
  RunResultRecord,
} from '../src/modules/evals/types.js';

const NOW = new Date('2026-01-15T10:00:00Z');
const BASELINE = 'PROMPT-BASELINE';
const CHANGED = 'PROMPT-CHANGED';
const BAD = 'PROMPT-BAD';

// Files 0-5 carry a must_find on line 2; files 6-7 carry a must_not_flag on line 2.
const FIND_FILES = [0, 1, 2, 3, 4, 5];
const SILENT_FILES = [6, 7];
// What each prompt reports (by file index).
const POLICY: Record<string, number[]> = {
  [BASELINE]: FIND_FILES,
  [CHANGED]: [0, 1, 2, 3],
  [BAD]: SILENT_FILES,
};

function diffFor(i: number): string {
  return [
    `diff --git a/src/f${i}.ts b/src/f${i}.ts`,
    'index 111..222 100644',
    `--- a/src/f${i}.ts`,
    `+++ b/src/f${i}.ts`,
    '@@ -1,2 +1,3 @@',
    ' const a = 1;',
    '+const b = 2;',
    ' const c = 3;',
    '',
  ].join('\n');
}

const CASES: CaseSnapshot[] = [...FIND_FILES, ...SILENT_FILES].map((i) => ({
  case_id: `case-${i}`,
  name: `case ${i}`,
  input_diff: diffFor(i),
  pr_title: 'PR',
  pr_body: null,
  head_sha: 'sha',
  expectations: [
    { kind: FIND_FILES.includes(i) ? 'must_find' : 'must_not_flag', file: `src/f${i}.ts`, start_line: 2, end_line: 2 },
  ],
}));

/** Answers according to the system prompt of the request. */
class PromptSensitiveLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const system = req.messages.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n');
    const all = JSON.stringify(req.messages);
    const policy = Object.entries(POLICY).find(([key]) => system.includes(key))?.[1] ?? [];
    const findings = policy
      .filter((i) => all.includes(`src/f${i}.ts`))
      .map((i) => ({
        id: `m${i}`,
        severity: 'WARNING',
        category: 'bug',
        title: `issue in f${i}`,
        file: `src/f${i}.ts`,
        start_line: 2,
        end_line: 2,
        rationale: 'r',
        confidence: 0.9,
        kind: 'finding',
      }));
    const fixture = { verdict: 'comment', summary: 's', score: 50, findings };
    return {
      data: (req.schema as { parse: (v: unknown) => T }).parse(fixture),
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0.01,
      raw: JSON.stringify(fixture),
      attempts: 1,
    };
  }
}

/** Only the store calls the runner makes; everything else is out of scope here. */
function narrowStore(run: EvalRunRecord) {
  const state = { run, finish: null as RunFinish | null };
  const results: RunResultRecord[] = CASES.map((c, position) => ({
    runId: run.id,
    position,
    caseId: c.case_id,
    caseSnapshot: c,
    status: 'pending',
    passed: false,
    result: null,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: null,
    durationMs: null,
    error: null,
  }));
  const store = {
    getRun: async () => state.run,
    markRunning: async () => true,
    runResults: async () => results,
    saveCaseResult: async (_r: string, position: number, o: CaseOutcome) => {
      results[position] = { ...results[position]!, ...o };
    },
    incrementFinished: async () => undefined,
    finishRun: async (_r: string, f: RunFinish) => {
      state.finish = f;
    },
  } as unknown as EvalStore;
  return { store, state, results };
}

async function runWith(prompt: string): Promise<RunFinish> {
  const run: EvalRunRecord = {
    id: 'run-1',
    workspaceId: 'ws',
    agentId: 'agent',
    status: 'queued',
    error: null,
    config: { agent_version: 1, provider: 'openai', model: 'm', system_prompt: prompt, strategy: 'single-pass', skills: [] },
    datasetVersion: 1,
    snapshotHash: 'h',
    caseCount: CASES.length,
    casesFinished: 0,
    casesPassed: 0,
    casesErrored: 0,
    recall: null,
    precision: null,
    citationPassRate: null,
    invalidCitations: 0,
    unlabelled: 0,
    costUsd: null,
    durationMs: null,
    createdAt: NOW,
    startedAt: null,
    finishedAt: null,
  };
  const { store, state } = narrowStore(run);
  const llm = new PromptSensitiveLLM('openai');
  const runner = new EvalRunner({
    store,
    uow: new MockUnitOfWork(),
    llm: async () => llm,
    now: () => NOW,
    log: { info: vi.fn(), warn: vi.fn() },
  });
  await runner.execute('ws', 'run-1');
  return state.finish!;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('eval sensitivity (8 cases, prompt-dependent fake model)', () => {
  it('baseline finds everything it should and flags nothing it should not', async () => {
    const base = await runWith(BASELINE);
    // all 6 must_find cases are found and no must_not_flag case is flagged
    expect(base).toMatchObject({ status: 'done', recall: 1, precision: 1, citationPassRate: 1, invalidCitations: 0 });
  });

  it('a changed prompt changes the metrics; the same prompt repeats them', async () => {
    const base = await runWith(BASELINE);
    const changed = await runWith(CHANGED);
    // the changed prompt misses two of six expected findings
    expect(changed.recall).toBeCloseTo(4 / 6);
    // everything it did report was still correct and grounded
    expect(changed.precision).toBe(1);
    expect(changed.citationPassRate).toBe(1);
    // different prompts give different recall
    expect(changed.recall).not.toBe(base.recall);
    // the same prompt gives the same numbers again
    const again = await runWith(BASELINE);
    expect({ r: again.recall, p: again.precision }).toEqual({ r: base.recall, p: base.precision });
  });

  it('a bad prompt has lower recall and precision than the baseline', async () => {
    const base = await runWith(BASELINE);
    const bad = await runWith(BAD);
    // the bad prompt finds none of the expected issues
    expect(bad.recall).toBe(0);
    expect(bad.recall!).toBeLessThan(base.recall!);
    // and it flags the lines it must not flag, so no true positive exists to give precision
    expect(bad.precision).toBe(0);
  });
});
