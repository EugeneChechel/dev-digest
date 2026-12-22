/**
 * Prompt caching for repeated context. The map-reduce chunks of one review share
 * everything before their diff; the engine flags it with `cacheContext`, and the
 * OpenRouter provider marks that prefix with `cache_control` only for models that need
 * an explicit mark (Anthropic). A single call is never marked: a cache write costs more.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { assemblePrompt } from '../src/prompt.js';
import { markCacheableContext, OpenRouterProvider } from '../src/llm/openrouter.js';
import { parseUnifiedDiff } from '../src/diff/parse.js';
import { reviewPullRequest } from '../src/review/run.js';

const fileDiff = (p: string) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1,1 +1,2 @@\n x\n+y\n`;
const twoFiles = parseUnifiedDiff(fileDiff('src/a.ts') + fileDiff('src/b.ts'));
const emptyReview = { verdict: 'approve', summary: 's', score: 100, findings: [] };

function recorder(seen: StructuredRequest<unknown>[]): LLMProvider {
  return {
    id: 'openrouter',
    async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      seen.push(req as StructuredRequest<unknown>);
      return { data: emptyReview as T, model: req.model, tokensIn: 0, tokensOut: 0, costUsd: 0, raw: '', attempts: 1 };
    },
    async listModels() {
      return [];
    },
    async complete() {
      throw new Error('not used');
    },
    async embed() {
      return [];
    },
  };
}

describe('markCacheableContext', () => {
  it('splits the user message before the diff and marks the context part', () => {
    const { messages } = assemblePrompt({ system: 'sys', task: 'Review.', skills: ['rule'], diff: 'D' });
    const out = markCacheableContext(messages) as Array<{ role: string; content: unknown }>;
    // the system message is unchanged (it is part of the cached prefix anyway)
    expect(out[0]).toEqual(messages[0]);
    const parts = out[1]!.content as Array<{ text: string; cache_control?: unknown }>;
    // two parts: the marked context, then the diff section
    expect(parts).toHaveLength(2);
    expect(parts[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(parts[0]!.text).toContain('## Skills / rules');
    expect(parts[1]!.text.startsWith('\n\n## Diff to review')).toBe(true);
    expect(parts[1]!.cache_control).toBeUndefined();
    // nothing is lost or reordered
    expect(parts.map((p) => p.text).join('')).toBe(messages[1]!.content);
  });

  it('leaves messages without the diff heading unchanged', () => {
    const messages = [{ role: 'user' as const, content: 'hello' }];
    expect(markCacheableContext(messages)).toEqual(messages);
  });
});

describe('reviewPullRequest cacheContext', () => {
  it('asks to cache the shared context for map-reduce chunks only', async () => {
    const chunked: StructuredRequest<unknown>[] = [];
    await reviewPullRequest({ systemPrompt: 's', model: 'm', diff: twoFiles, llm: recorder(chunked), strategy: 'map-reduce' });
    // two chunks, both flagged
    expect(chunked).toHaveLength(2);
    expect(chunked.every((r) => r.cacheContext === true)).toBe(true);
    const single: StructuredRequest<unknown>[] = [];
    await reviewPullRequest({ systemPrompt: 's', model: 'm', diff: twoFiles, llm: recorder(single), strategy: 'single-pass' });
    // one call: no cache write premium
    expect(single).toHaveLength(1);
    expect(single[0]!.cacheContext).toBeUndefined();
  });
});

describe('OpenRouterProvider cache_control', () => {
  let bodies: Array<{ model: string; messages: Array<{ role: string; content: unknown }> }> = [];
  let server: http.Server;
  let baseURL = '';
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        bodies.push(JSON.parse(raw));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '{"a":"ok"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  beforeEach(() => {
    bodies = [];
  });
  const { messages } = assemblePrompt({ system: 'sys', task: 'Review.', diff: 'D' });
  const call = (model: string, cacheContext?: boolean) =>
    new OpenRouterProvider('k', { baseURL }).completeStructured({ model, schema: z.object({ a: z.string() }), schemaName: 'T', messages, maxRetries: 0, ...(cacheContext ? { cacheContext } : {}) });

  it('marks the context for an Anthropic model when the context repeats', async () => {
    await call('anthropic/claude-sonnet-4.5', true);
    // the user message is sent as parts, the first one with cache_control
    const user = bodies[0]!.messages[1]!;
    expect(Array.isArray(user.content)).toBe(true);
    expect((user.content as Array<{ cache_control?: unknown }>)[0]!.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('sends plain text for other models and for a one-off call', async () => {
    await call('openai/gpt-4.1', true); // caches a repeated prefix by itself
    await call('anthropic/claude-sonnet-4.5'); // one call: a cache write would only cost more
    for (const b of bodies) expect(typeof b.messages[1]!.content).toBe('string');
  });
});
