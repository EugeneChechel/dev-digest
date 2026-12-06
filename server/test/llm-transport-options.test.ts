/**
 * CR-7 — per-request `signal` reaches the SDK even without `transportRetries`. Without
 * `transportRetries` the adapters behave as before the feature: the SDK timeout is NOT set from
 * `timeoutMs` (OpenAI/Anthropic rely only on the outer withTimeout, which bounds the wait, not the
 * HTTP request). Bare-`timeoutMs` SDK timeouts are known debt (CR-17/CR-25/CR-30/CR-31), out of scope.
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
    // Only the outer withTimeout ends the wait here (no SDK timeout without `transportRetries`);
    // the underlying HTTP request is not cancelled and retry counts are not observable.
    const t0 = Date.now();
    await expect(make().completeStructured({ ...req, timeoutMs: 200 })).rejects.toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(5_000);
  }, 20_000);
});
