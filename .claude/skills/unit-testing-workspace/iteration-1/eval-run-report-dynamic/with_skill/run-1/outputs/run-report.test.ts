import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRunReport, postReport, type RunReport, type RunStats } from '../../src/modules/_eval/run-report.js';

const NOW = new Date('2026-01-15T10:00:00Z');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function stats(overrides: Partial<RunStats> = {}): RunStats {
  return {
    agent: 'security-reviewer',
    pr: 42,
    findings: 3,
    tokensIn: 1500,
    tokensOut: 500,
    startedAt: new Date('2026-01-15T09:58:00Z'),
    finishedAt: new Date('2026-01-15T09:59:30Z'),
    ...overrides,
  };
}

function report(overrides: Partial<RunReport> = {}): RunReport {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    generatedAt: NOW.toISOString(),
    title: 'security-reviewer on PR #42: 3 findings',
    durationSec: 90,
    costUsd: 0.004,
    markdown: '## security-reviewer on PR #42: 3 findings',
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // start every test from a known env: no price override, no webhook
  vi.stubEnv('DEVDIGEST_PRICE_PER_1K', undefined);
  vi.stubEnv('DEVDIGEST_WEBHOOK_URL', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('buildRunReport', () => {
  it('summarises a run with duration, default-priced cost and a timestamped markdown table', () => {
    const r = buildRunReport(stats());

    // the report is stamped with the (frozen) current time
    expect(r.generatedAt).toBe('2026-01-15T10:00:00.000Z');

    // 90 seconds elapsed between start and finish
    expect(r.durationSec).toBe(90);

    // 2000 tokens at the default $0.002 per 1k cost $0.004
    expect(r.costUsd).toBe(0.004);

    // the title names the agent, the PR and the pluralised finding count
    expect(r.title).toBe('security-reviewer on PR #42: 3 findings');

    // the markdown is a heading, a duration/tokens/cost table and the generation stamp
    expect(r.markdown.split('\n')).toEqual([
      '## security-reviewer on PR #42: 3 findings',
      '',
      '| Duration | Tokens | Cost |',
      '|---|---|---|',
      '| 90s | 2000 | $0.0040 |',
      '',
      '_Generated 2026-01-15T10:00:00.000Z_',
    ]);
  });

  it('gives every report a fresh UUID v4 id', () => {
    const a = buildRunReport(stats());
    const b = buildRunReport(stats());

    // ids are UUID v4 and two reports of the same run never share one
    expect(a.id).toMatch(UUID_RE);
    expect(b.id).toMatch(UUID_RE);
    expect(a.id).not.toBe(b.id);
  });

  it.each([
    [0, 'security-reviewer on PR #42: clean'],
    [1, 'security-reviewer on PR #42: 1 finding'],
    [2, 'security-reviewer on PR #42: 2 findings'],
  ])('titles a run with %i findings correctly', (findings, expected) => {
    // zero findings reads "clean", one is singular, more are plural
    expect(buildRunReport(stats({ findings })).title).toBe(expected);
  });

  it('rounds the duration to whole seconds', () => {
    const r = buildRunReport(
      stats({ startedAt: new Date('2026-01-15T09:59:00.000Z'), finishedAt: new Date('2026-01-15T09:59:01.500Z') }),
    );

    // 1.5 s rounds to 2 s
    expect(r.durationSec).toBe(2);
  });

  it('never reports a negative duration when the clocks are skewed', () => {
    const r = buildRunReport(
      stats({ startedAt: new Date('2026-01-15T10:00:00Z'), finishedAt: new Date('2026-01-15T09:59:00Z') }),
    );

    // a finish before the start is clamped to 0 s
    expect(r.durationSec).toBe(0);
    expect(r.markdown).toContain('| 0s |');
  });

  it('uses the configured price per 1k tokens', () => {
    vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0.01');

    const r = buildRunReport(stats());

    // 2000 tokens at $0.01 per 1k cost $0.02
    expect(r.costUsd).toBe(0.02);
    expect(r.markdown).toContain('$0.0200');
  });

  it('accepts a free price of 0', () => {
    vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0');

    // an explicit zero price is valid and makes the run free
    expect(buildRunReport(stats()).costUsd).toBe(0);
  });

  it.each(['abc', '-1', 'Infinity'])('falls back to the default price for an invalid value %j', (raw) => {
    vi.stubEnv('DEVDIGEST_PRICE_PER_1K', raw);

    // non-numeric, negative or infinite prices are ignored in favour of $0.002 per 1k
    expect(buildRunReport(stats()).costUsd).toBe(0.004);
  });

  it('rounds the cost to four decimal places', () => {
    vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0.003');

    const r = buildRunReport(stats({ tokensIn: 1000, tokensOut: 234 }));

    // 1234 tokens at $0.003 per 1k is $0.003702, reported as $0.0037
    expect(r.costUsd).toBe(0.0037);
    expect(r.markdown).toContain('| 1234 | $0.0037 |');
  });
});

describe('postReport', () => {
  it('refuses to post when no webhook URL is configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // a missing webhook is a configuration error, not a silent skip
    await expect(postReport(report())).rejects.toThrow('DEVDIGEST_WEBHOOK_URL is not set');

    // nothing is sent over the network
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats an empty webhook URL as not configured', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // an empty string is rejected the same way as an unset variable
    await expect(postReport(report())).rejects.toThrow('DEVDIGEST_WEBHOOK_URL is not set');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs the report id and markdown as JSON to the webhook and reports success', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = report({ markdown: '## hello\n| table |' });

    const ok = await postReport(r);

    // a 2xx response counts as delivered
    expect(ok).toBe(true);

    // exactly one JSON POST goes to the configured webhook
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://hooks.example.test/devdigest');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });

    // the payload carries only the report id and its markdown as text
    expect(JSON.parse(init.body as string)).toEqual({ id: r.id, text: '## hello\n| table |' });
  });

  it('reports failure when the webhook answers with a non-2xx status', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 500 })));

    // a server error is returned as false, not thrown
    await expect(postReport(report())).resolves.toBe(false);
  });

  it('propagates a network error from fetch', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    // a transport failure surfaces to the caller instead of being swallowed
    await expect(postReport(report())).rejects.toThrow('fetch failed');
  });
});
