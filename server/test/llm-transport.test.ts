/**
 * T7 — OpenAI / Anthropic adapters: with `transportRetries: 0` and `maxRetries: 0` each failure
 * mode costs exactly ONE HTTP request (SPEC-15 AC-44, AC-55, NFR-4). Local node:http stub.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { StructuredOutputError } from '../src/platform/structured.js';
import type { LLMProvider } from '@devdigest/shared';

type Mode = '500' | '429' | 'slow' | 'bad';
let mode: Mode = '500';
let requests = 0;
let server: http.Server;
let origin = '';

const openaiBody = (content: string) =>
  JSON.stringify({
    id: 'x', object: 'chat.completion', created: 0, model: 'm',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
const anthropicBody = (input: unknown) =>
  JSON.stringify({
    id: 'x', type: 'message', role: 'assistant', model: 'm', stop_reason: 'tool_use', stop_sequence: null,
    content: [{ type: 'tool_use', id: 't1', name: 'T', input }],
    usage: { input_tokens: 1, output_tokens: 1 },
  });

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests += 1;
      const anthropic = (req.url ?? '').includes('/messages');
      const send = (code: number, body: string) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(body);
      };
      if (mode === '500') return send(500, '{"error":{"message":"boom"}}');
      if (mode === '429') return send(429, '{"error":{"message":"slow"}}');
      const good = anthropic ? anthropicBody({ a: 'x' }) : openaiBody('{"a":"x"}');
      if (mode === 'slow') return void setTimeout(() => !res.destroyed && send(200, good), 3000);
      return send(200, anthropic ? anthropicBody({ wrong: 1 }) : openaiBody('not json'));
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

const schema = z.object({ a: z.string() });
const req = {
  model: 'm', schema, schemaName: 'T', messages: [{ role: 'user' as const, content: 'hi' }],
  maxRetries: 0, transportRetries: 0,
};

const providers: [string, () => LLMProvider][] = [
  ['OpenAIProvider', () => new OpenAIProvider('k', { baseURL: `${origin}/v1` })],
  ['AnthropicProvider', () => new AnthropicProvider('k', { baseURL: origin })],
];

describe.each(providers)('%s transport', (_name, make) => {
  it.each(['500', '429'] as const)('HTTP %s is not retried', async (m) => {
    mode = m;
    await expect(make().completeStructured(req)).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  it('a slow response times out without a second request', async () => {
    mode = 'slow';
    await expect(make().completeStructured({ ...req, timeoutMs: 200 })).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });

  it('invalid output is a StructuredOutputError after one request', async () => {
    mode = 'bad';
    await expect(make().completeStructured(req)).rejects.toBeInstanceOf(StructuredOutputError);
    expect(requests).toBe(1);
  });

  it('abort() cancels the in-flight request', async () => {
    mode = 'slow';
    const ac = new AbortController();
    const pending = make().completeStructured({ ...req, signal: ac.signal });
    setTimeout(() => ac.abort(), 100);
    await expect(pending).rejects.toBeTruthy();
    expect(requests).toBe(1);
  });
});
