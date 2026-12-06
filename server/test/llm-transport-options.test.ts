/**
 * CR-7 — per-request `signal` / `timeoutMs` reach the SDK even without `transportRetries`,
 * and without `transportRetries` the SDK's own retry policy is unchanged.
 * Local node:http stub that never answers in time.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import type { LLMProvider } from '@devdigest/shared';

let requests = 0;
let server: http.Server;
let origin = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests += 1;
      setTimeout(() => !res.destroyed && res.end('{}'), 10_000);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
beforeEach(() => {
  requests = 0;
});

const req = { model: 'm', schema: z.object({ a: z.string() }), schemaName: 'T', messages: [{ role: 'user' as const, content: 'hi' }], maxRetries: 0 };

const providers: [string, () => LLMProvider][] = [
  ['OpenAIProvider', () => new OpenAIProvider('k', { baseURL: `${origin}/v1` })],
  ['AnthropicProvider', () => new AnthropicProvider('k', { baseURL: origin })],
];

describe.each(providers)('%s per-request options without transportRetries', (_n, make) => {
  it('an abort signal cancels the call after exactly one request', async () => {
    const ac = new AbortController();
    const pending = make().completeStructured({ ...req, signal: ac.signal });
    setTimeout(() => ac.abort(), 150);
    await expect(pending).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  it('timeoutMs ends the call well before the stub answers', async () => {
    // The adapter also races the call against timeoutMs, so retry counts are not observable here;
    // reviewer-core's openrouter test pins the "default retries unchanged" half.
    const t0 = Date.now();
    await expect(make().completeStructured({ ...req, timeoutMs: 200 })).rejects.toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(5_000);
  }, 20_000);

  // CR-17: a bare timeoutMs pins SDK maxRetries 0 (no orphaned billed HTTP retries).
  it('bare timeoutMs sends exactly one HTTP request and aborts it', async () => {
    await expect(make().completeStructured({ ...req, timeoutMs: 200 })).rejects.toBeTruthy();
    await new Promise((r) => setTimeout(r, 1_500));
    expect(requests).toBe(1);
  }, 20_000);
});
