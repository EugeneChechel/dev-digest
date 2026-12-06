/** Secrets file location: default under ~/.devdigest, overridable for hermetic e2e (CR-2). */
import { describe, it, expect } from 'vitest';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadConfig } from '../src/platform/config.js';
import { LocalSecretsProvider } from '../src/adapters/secrets/local.js';

describe('loadConfig secretsPath', () => {
  it('defaults to ~/.devdigest/secrets.json', () => {
    expect(loadConfig({ NODE_ENV: 'test' } as NodeJS.ProcessEnv).secretsPath).toBe(
      join(homedir(), '.devdigest', 'secrets.json'),
    );
  });

  it('uses DEVDIGEST_SECRETS_PATH when set (absolute)', () => {
    const cfg = loadConfig({ NODE_ENV: 'test', DEVDIGEST_SECRETS_PATH: '/tmp/e2e/secrets.json' } as NodeJS.ProcessEnv);
    expect(cfg.secretsPath).toBe(resolve('/tmp/e2e/secrets.json'));
  });

  it('an empty env value counts as no key', async () => {
    const secrets = new LocalSecretsProvider('/nonexistent/secrets.json', { ANTHROPIC_API_KEY: '', GITHUB_TOKEN: '' });
    expect(await secrets.get('ANTHROPIC_API_KEY')).toBeFalsy();
    expect(await secrets.get('GITHUB_TOKEN')).toBeFalsy();
  });
});
