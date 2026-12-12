import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLLMProvider } from '../../src/adapters/mocks.js';
import {
  buildPrompt,
  summarizeFindings,
  SummaryError,
  type FindingInput,
} from '../../src/modules/_eval/findings-summary.js';

// The code under test reads no clock, timers or randomness, so no fake timers
// are needed. Every fake is built inside the test that uses it.

const MODEL = 'gpt-4.1';

function finding(overrides: Partial<FindingInput> = {}): FindingInput {
  return { file: 'src/a.ts', line: 1, severity: 'info', message: 'msg', ...overrides };
}

/** Request recorded by the fake for its single completeStructured call. */
function structuredRequest(llm: MockLLMProvider) {
  const call = llm.calls.find((c) => c.method === 'completeStructured');
  return call?.req as {
    model: string;
    schemaName: string;
    temperature: number;
    messages: { role: string; content: string }[];
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('buildPrompt', () => {
  it('orders findings by severity, then file, then line', () => {
    const prompt = buildPrompt([
      finding({ severity: 'info', file: 'a.ts', line: 1, message: 'i' }),
      finding({ severity: 'warning', file: 'b.ts', line: 9, message: 'w-b9' }),
      finding({ severity: 'warning', file: 'b.ts', line: 2, message: 'w-b2' }),
      finding({ severity: 'warning', file: 'a.ts', line: 5, message: 'w-a5' }),
      finding({ severity: 'critical', file: 'z.ts', line: 3, message: 'c' }),
    ]);

    // critical comes first, warnings are grouped by file then line, info last
    expect(prompt.split('\n')).toEqual([
      '- [critical] z.ts:3 c',
      '- [warning] a.ts:5 w-a5',
      '- [warning] b.ts:2 w-b2',
      '- [warning] b.ts:9 w-b9',
      '- [info] a.ts:1 i',
    ]);
  });

  it('does not reorder the caller\'s array', () => {
    const input = [finding({ severity: 'info', file: 'b.ts' }), finding({ severity: 'critical', file: 'a.ts' })];
    const before = input.map((f) => f.file);

    buildPrompt(input);

    // the input array keeps its original order after the prompt is built
    expect(input.map((f) => f.file)).toEqual(before);
  });

  it('caps the prompt at 20 findings and reports how many were omitted', () => {
    const many = Array.from({ length: 23 }, (_, i) =>
      finding({ severity: 'info', file: 'a.ts', line: i + 1, message: `m${i + 1}` }),
    );

    const lines = buildPrompt(many).split('\n');

    // 20 finding lines plus one trailer line
    expect(lines).toHaveLength(21);

    // the trailer names the exact number of findings left out
    expect(lines.at(-1)).toBe('(3 more omitted)');

    // the 20 kept findings are the first ones after sorting (lines 1..20)
    expect(lines[19]).toBe('- [info] a.ts:20 m20');
  });

  it('keeps critical findings when truncating a long list', () => {
    const infos = Array.from({ length: 25 }, (_, i) => finding({ severity: 'info', line: i + 1 }));
    const critical = finding({ severity: 'critical', file: 'z.ts', line: 99, message: 'boom' });

    const prompt = buildPrompt([...infos, critical]);

    // a critical finding at the end of the input still makes it into the prompt, first
    expect(prompt.split('\n')[0]).toBe('- [critical] z.ts:99 boom');
  });

  it('adds no omitted trailer at exactly 20 findings', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => finding({ line: i + 1 }));

    const prompt = buildPrompt(twenty);

    // exactly at the cap nothing is dropped, so there is no trailer
    expect(prompt).not.toContain('omitted');
    expect(prompt.split('\n')).toHaveLength(20);
  });

  it('returns an empty string for no findings', () => {
    // no findings produce an empty prompt body
    expect(buildPrompt([])).toBe('');
  });
});

describe('summarizeFindings', () => {
  it('returns a low-risk "No findings" summary without calling the model', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'x', risk: 'high' } });

    const summary = await summarizeFindings(llm, MODEL, []);

    // an empty review is low risk and costs nothing
    expect(summary).toEqual({ headline: 'No findings', risk: 'low', costUsd: 0 });

    // the model is not called at all for an empty review
    expect(llm.calls).toHaveLength(0);
  });

  it('sends a deterministic structured request built from the findings', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'ok', risk: 'low' } });
    const findings = [
      finding({ severity: 'info', file: 'b.ts', line: 2, message: 'nit' }),
      finding({ severity: 'warning', file: 'a.ts', line: 7, message: 'leak' }),
    ];

    await summarizeFindings(llm, MODEL, findings);
    const req = structuredRequest(llm);

    // exactly one structured call goes to the provider
    expect(llm.calls.map((c) => c.method)).toEqual(['completeStructured']);

    // the request uses the caller's model, the summary schema and temperature 0
    expect(req).toMatchObject({ model: MODEL, schemaName: 'FindingsSummary', temperature: 0 });

    // the user message is the sorted findings prompt
    expect(req.messages.find((m) => m.role === 'user')?.content).toBe(buildPrompt(findings));

    // a system message instructs the model what to produce
    expect(req.messages[0]?.role).toBe('system');
  });

  it('returns the model headline trimmed, its risk and the provider cost', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: { headline: '  Two minor issues in auth  ', risk: 'medium' },
      costUsd: 0.0042,
    });

    const summary = await summarizeFindings(llm, MODEL, [finding({ severity: 'warning' })]);

    // headline whitespace is trimmed, model risk is kept without criticals, cost is passed through
    expect(summary).toEqual({ headline: 'Two minor issues in auth', risk: 'medium', costUsd: 0.0042 });
  });

  it('forces high risk when any finding is critical, whatever the model says', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'Looks fine', risk: 'low' } });

    const summary = await summarizeFindings(llm, MODEL, [
      finding({ severity: 'info' }),
      finding({ severity: 'critical' }),
    ]);

    // a critical finding overrides a "low" model rating
    expect(summary.risk).toBe('high');
  });

  it('keeps the model risk when there are no critical findings', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'Minor', risk: 'low' } });

    const summary = await summarizeFindings(llm, MODEL, [finding({ severity: 'warning' })]);

    // without criticals the model rating is trusted
    expect(summary.risk).toBe('low');
  });

  it('reports zero cost when the provider returns no cost', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: { headline: 'Minor', risk: 'low' },
      costUsd: null,
    });

    const summary = await summarizeFindings(llm, MODEL, [finding()]);

    // an unknown cost is reported as 0, never null
    expect(summary.costUsd).toBe(0);
  });

  it('wraps a provider failure in SummaryError and keeps the original error', async () => {
    const providerError = new Error('503 Service Unavailable');
    const llm = new MockLLMProvider('openai', { structuredError: providerError });

    const result = summarizeFindings(llm, MODEL, [finding()]);

    // the caller gets a SummaryError with a stable message
    await expect(result).rejects.toBeInstanceOf(SummaryError);
    await expect(result).rejects.toThrow('Summary generation failed');

    // the provider error is kept as the cause for diagnostics
    await expect(result).rejects.toMatchObject({ name: 'SummaryError', cause: providerError });
  });

  it('wraps model output that fails the summary schema in SummaryError', async () => {
    // empty headline and an unknown risk violate SummarySchema
    const llm = new MockLLMProvider('openai', { structured: { headline: '', risk: 'extreme' } });

    // invalid structured output surfaces as SummaryError, not as a raw parse error
    await expect(summarizeFindings(llm, MODEL, [finding()])).rejects.toBeInstanceOf(SummaryError);
  });
});
