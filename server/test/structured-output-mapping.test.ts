/**
 * CR-6 — a StructuredOutputError that escapes a service is an upstream failure:
 * 502 external_service_error with a generic message, never the raw model output.
 * No DB: the error handler is exercised through a throwaway route on the real app.
 */
import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { StructuredOutputError } from '../src/platform/structured.js';

describe('error handler: StructuredOutputError', () => {
  it('answers 502 external_service_error without leaking the raw model output', async () => {
    const app = await buildApp({ config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv) });
    app.get('/__structured-boom', async () => {
      throw new StructuredOutputError('schema mismatch at $.a', 'RAW-MODEL-OUTPUT-SECRET');
    });
    const res = await app.inject({ method: 'GET', url: '/__structured-boom' });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('external_service_error');
    expect(res.body).not.toContain('RAW-MODEL-OUTPUT-SECRET');
    expect(res.body).not.toContain('$.a');
    await app.close();
  });
});
