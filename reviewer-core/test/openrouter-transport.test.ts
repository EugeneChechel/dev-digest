/**
 * T6 — OpenRouterProvider transport: with `transportRetries: 0` and `maxRetries: 0` every
 * failure mode costs exactly ONE HTTP request (SPEC-15 AC-44, AC-55). Local node:http stub,
 * no network.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/llm/openrouter.js';
import { StructuredOutputError } from '../src/llm/structured.js';

type Mode = 'ok' | '500' | '429' | 'slow' | 'badjson';
let mode: Mode = 'ok';
let requests = 0;
let server: http.Server;
let baseURL = '';

const completion = (content: string) =>
  JSON.stringify({
    id: 'x', object: 'chat.completion', created: 0, model: 'm',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 3, completion_tokens: 2 },
  });

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests += 1;
      const send = (code: number, body: string) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(body);
      };
      if (mode === '500') return send(500, '{"error":{"message":"boom"}}');
      if (mode === '429') return send(429, '{"error":{"message":"slow down"}}');
      if (mode === 'badjson') return send(200, completion('this is not json'));
      if (mode === 'slow') return void setTimeout(() => !res.destroyed && send(200, completion('{"a":"x"}')), 3000);
      return send(200, completion('{"a":"x"}'));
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
  mode = 'ok';
});

const schema = z.object({ a: z.string() });
const base = { model: 'm', schema, schemaName: 'T', messages: [{ role: 'user' as const, content: 'hi' }] };
const pinned = { ...base, maxRetries: 0, transportRetries: 0 };

describe('OpenRouterProvider — one request when pinned', () => {
  it.each(['500', '429'] as const)('HTTP %s is not retried', async (m) => {
    mode = m;
    const p = new OpenRouterProvider('k', { baseURL }); // client default maxRetries 2 must be overridden per request
    await expect(p.completeStructured(pinned)).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  it('a slow response times out after timeoutMs without a second request', async () => {
    mode = 'slow';
    const p = new OpenRouterProvider('k', { baseURL });
    await expect(p.completeStructured({ ...pinned, timeoutMs: 200 })).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  it('invalid JSON ends in StructuredOutputError after one request', async () => {
    mode = 'badjson';
    const p = new OpenRouterProvider('k', { baseURL });
    await expect(p.completeStructured(pinned)).rejects.toBeInstanceOf(StructuredOutputError);
    expect(requests).toBe(1);
  });

  it('an abort signal cancels the in-flight request', async () => {
    mode = 'slow';
    const p = new OpenRouterProvider('k', { baseURL });
    const ac = new AbortController();
    const pending = p.completeStructured({ ...pinned, signal: ac.signal });
    setTimeout(() => ac.abort(), 100);
    await expect(pending).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });
});

describe('OpenRouterProvider — controls', () => {
  it('without transportRetries the client default applies (500 is retried)', async () => {
    mode = '500';
    const p = new OpenRouterProvider('k', { baseURL, maxRetries: 1 });
    await expect(p.completeStructured({ ...base, maxRetries: 0 })).rejects.toBeTruthy();
    expect(requests).toBeGreaterThanOrEqual(2);
  });

  it('the repair loop is driven by maxRetries only: invalid JSON, default maxRetries 2, transportRetries 0 → 3 requests', async () => {
    mode = 'badjson';
    const p = new OpenRouterProvider('k', { baseURL });
    await expect(p.completeStructured({ ...base, transportRetries: 0 })).rejects.toBeInstanceOf(StructuredOutputError);
    expect(requests).toBe(3);
  });
});
