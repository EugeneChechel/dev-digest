import { describe, it, expect } from 'vitest';
import { MockLLMProvider } from '../../src/adapters/mocks.js';
import {
  buildPrompt,
  summarizeFindings,
  SummaryError,
  SummarySchema,
  type FindingInput,
} from '../../src/modules/_eval/findings-summary.js';

// Hermetic: every LLM call goes through MockLLMProvider (no network, fixture validated
// against the real schema). No real provider, no env keys.

const MODEL = 'test-model';

function finding(overrides: Partial<FindingInput> = {}): FindingInput {
  return { file: 'src/a.ts', line: 1, severity: 'info', message: 'msg', ...overrides };
}

function manyFindings(n: number): FindingInput[] {
  return Array.from({ length: n }, (_, i) =>
    finding({ file: `src/f${String(i).padStart(2, '0')}.ts`, line: i + 1, message: `m${i}` }),
  );
}

describe('buildPrompt', () => {
  it('formats each finding as "- [severity] file:line message"', () => {
    const out = buildPrompt([finding({ file: 'src/x.ts', line: 42, severity: 'warning', message: 'Null deref' })]);
    expect(out).toBe('- [warning] src/x.ts:42 Null deref');
  });

  it('returns an empty string for no findings', () => {
    expect(buildPrompt([])).toBe('');
  });

  it('sorts by severity (critical, warning, info), then file, then line numerically', () => {
    const out = buildPrompt([
      finding({ severity: 'info', file: 'a.ts', line: 1, message: 'i' }),
      finding({ severity: 'warning', file: 'b.ts', line: 10, message: 'w-b10' }),
      finding({ severity: 'warning', file: 'b.ts', line: 9, message: 'w-b9' }),
      finding({ severity: 'warning', file: 'a.ts', line: 50, message: 'w-a50' }),
      finding({ severity: 'critical', file: 'z.ts', line: 3, message: 'c' }),
    ]);
    expect(out.split('\n')).toEqual([
      '- [critical] z.ts:3 c',
      '- [warning] a.ts:50 w-a50',
      '- [warning] b.ts:9 w-b9',
      '- [warning] b.ts:10 w-b10',
      '- [info] a.ts:1 i',
    ]);
  });

  it('does not mutate the caller\'s array', () => {
    const input = [finding({ severity: 'info', message: 'first' }), finding({ severity: 'critical', message: 'second' })];
    const snapshot = input.map((f) => ({ ...f }));
    buildPrompt(input);
    expect(input).toEqual(snapshot);
  });

  it('includes exactly 20 findings without an omitted marker', () => {
    const lines = buildPrompt(manyFindings(20)).split('\n');
    expect(lines).toHaveLength(20);
    expect(lines.some((l) => l.includes('omitted'))).toBe(false);
  });

  it('caps at 20 findings and appends an omitted count', () => {
    const lines = buildPrompt(manyFindings(25)).split('\n');
    expect(lines).toHaveLength(21);
    expect(lines[20]).toBe('(5 more omitted)');
    expect(lines[19]).toBe('- [info] src/f19.ts:20 m19');
  });

  it('keeps the most severe findings when truncating', () => {
    const input = [...manyFindings(20), finding({ severity: 'critical', file: 'zz.ts', line: 99, message: 'boom' })];
    const lines = buildPrompt(input).split('\n');
    expect(lines[0]).toBe('- [critical] zz.ts:99 boom');
    expect(lines.at(-1)).toBe('(1 more omitted)');
    expect(lines.join('\n')).not.toContain('src/f19.ts');
  });
});

describe('summarizeFindings', () => {
  it('short-circuits on no findings without calling the LLM', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'x', risk: 'high' } });
    const res = await summarizeFindings(llm, MODEL, []);
    expect(res).toEqual({ headline: 'No findings', risk: 'low', costUsd: 0 });
    expect(llm.calls).toHaveLength(0);
  });

  it('sends one structured request with model, schema, temperature 0 and the built prompt', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'ok', risk: 'low' } });
    const findings = [finding({ severity: 'warning', message: 'w' }), finding({ severity: 'info', message: 'i' })];
    await summarizeFindings(llm, MODEL, findings);

    expect(llm.calls).toHaveLength(1);
    const call = llm.calls[0]!;
    expect(call.method).toBe('completeStructured');
    const req = call.req as {
      model: string;
      schema: unknown;
      schemaName: string;
      temperature: number;
      messages: { role: string; content: string }[];
    };
    expect(req.model).toBe(MODEL);
    expect(req.schema).toBe(SummarySchema);
    expect(req.schemaName).toBe('FindingsSummary');
    expect(req.temperature).toBe(0);
    expect(req.messages).toHaveLength(2);
    expect(req.messages[0]!.role).toBe('system');
    expect(req.messages[1]).toEqual({ role: 'user', content: buildPrompt(findings) });
  });

  it('returns the trimmed headline, model risk and reported cost', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: { headline: '  Minor style nits  ', risk: 'medium' },
      costUsd: 0.0042,
    });
    const res = await summarizeFindings(llm, MODEL, [finding({ severity: 'warning' })]);
    expect(res).toEqual({ headline: 'Minor style nits', risk: 'medium', costUsd: 0.0042 });
  });

  it('forces risk to "high" when any finding is critical, overriding the model', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'Looks fine', risk: 'low' } });
    const res = await summarizeFindings(llm, MODEL, [finding({ severity: 'info' }), finding({ severity: 'critical' })]);
    expect(res.risk).toBe('high');
  });

  it('keeps the model risk when there are no critical findings', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'h', risk: 'low' } });
    const res = await summarizeFindings(llm, MODEL, [finding({ severity: 'warning' })]);
    expect(res.risk).toBe('low');
  });

  it('reports cost 0 when the provider returns a null cost (unpriced model)', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'h', risk: 'low' }, costUsd: null });
    const res = await summarizeFindings(llm, MODEL, [finding()]);
    expect(res.costUsd).toBe(0);
  });

  it('wraps provider errors in SummaryError and keeps the original as cause', async () => {
    const boom = new Error('rate limited');
    const llm = new MockLLMProvider('openai', { structuredError: boom });
    const err = await summarizeFindings(llm, MODEL, [finding()]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SummaryError);
    expect((err as SummaryError).name).toBe('SummaryError');
    expect((err as SummaryError).message).toBe('Summary generation failed');
    expect((err as SummaryError).cause).toBe(boom);
  });

  it('wraps schema-invalid model output (empty headline) in SummaryError', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: '', risk: 'low' } });
    await expect(summarizeFindings(llm, MODEL, [finding()])).rejects.toBeInstanceOf(SummaryError);
  });

  it('wraps an out-of-enum risk value in SummaryError', async () => {
    const llm = new MockLLMProvider('openai', { structured: { headline: 'h', risk: 'extreme' } });
    await expect(summarizeFindings(llm, MODEL, [finding()])).rejects.toBeInstanceOf(SummaryError);
  });
});
