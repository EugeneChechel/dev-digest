/**
 * CR-7 / CR-11 — OpenRouterProvider forwards `signal` per request even without `transportRetries`;
 * `timeoutMs` becomes an SDK timeout only together with `transportRetries`. Without it the client
 * behaves as before the feature (client-level 90 s timeout, maxRetries 2, no per-request timeout);
 * bare-`timeoutMs` handling is known debt (CR-17/CR-25/CR-30/CR-31), out of scope here.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/llm/openrouter.js';

let requests = 0;
let server: http.Server;
let baseURL = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests += 1;
      setTimeout(() => !res.destroyed && res.end('{}'), 10_000);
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
  requests = 0;
});

const req = { model: 'm', schema: z.object({ a: z.string() }), schemaName: 'T', messages: [{ role: 'user' as const, content: 'hi' }], maxRetries: 0 };

describe('OpenRouterProvider per-request options without transportRetries', () => {
  it('an abort signal cancels the call after one request', async () => {
    const ac = new AbortController();
    const pending = new OpenRouterProvider('k', { baseURL }).completeStructured({ ...req, signal: ac.signal });
    setTimeout(() => ac.abort(), 150);
    await expect(pending).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  // CR-11: a bare `timeoutMs` must NOT become an SDK timeout (it would re-arm on every default
  // HTTP retry); the SDK timeout is applied only together with a pinned `transportRetries`.
  it('timeoutMs with transportRetries: 0 ends the call early after exactly one request', async () => {
    const p = new OpenRouterProvider('k', { baseURL, maxRetries: 1 });
    await expect(p.completeStructured({ ...req, timeoutMs: 200, transportRetries: 0 })).rejects.toBeTruthy();
    expect(requests).toBe(1);
  }, 20_000);
});
