import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(() => '00000000-0000-4000-8000-000000000001') };
});

import { buildRunReport, postReport, type RunReport, type RunStats } from '../../src/modules/_eval/run-report.js';

const NOW = new Date('2026-01-15T10:00:00.000Z');

function makeStats(overrides: Partial<RunStats> = {}): RunStats {
  return {
    agent: 'security',
    pr: 42,
    findings: 3,
    tokensIn: 1500,
    tokensOut: 500,
    startedAt: new Date('2026-01-15T09:58:00.000Z'),
    finishedAt: new Date('2026-01-15T09:59:30.000Z'),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.unstubAllEnvs();
  // Start every test without a price override so the default applies.
  vi.stubEnv('DEVDIGEST_PRICE_PER_1K', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('buildRunReport', () => {
  it('builds a full report with the default price', () => {
    const report = buildRunReport(makeStats());

    expect(report).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      generatedAt: '2026-01-15T10:00:00.000Z',
      title: 'security on PR #42: 3 findings',
      durationSec: 90,
      costUsd: 0.004,
      markdown: [
        '## security on PR #42: 3 findings',
        '',
        '| Duration | Tokens | Cost |',
        '|---|---|---|',
        '| 90s | 2000 | $0.0040 |',
        '',
        '_Generated 2026-01-15T10:00:00.000Z_',
      ].join('\n'),
    });
  });

  describe('title', () => {
    it.each([
      [0, 'security on PR #42: clean'],
      [1, 'security on PR #42: 1 finding'],
      [2, 'security on PR #42: 2 findings'],
    ])('findings=%i -> %s', (findings, expected) => {
      expect(buildRunReport(makeStats({ findings })).title).toBe(expected);
    });
  });

  describe('durationSec', () => {
    it('rounds to the nearest second (half rounds up)', () => {
      const startedAt = new Date('2026-01-15T09:00:00.000Z');
      expect(buildRunReport(makeStats({ startedAt, finishedAt: new Date(startedAt.getTime() + 1500) })).durationSec).toBe(2);
      expect(buildRunReport(makeStats({ startedAt, finishedAt: new Date(startedAt.getTime() + 1499) })).durationSec).toBe(1);
    });

    it('is zero for identical timestamps', () => {
      const t = new Date('2026-01-15T09:00:00.000Z');
      expect(buildRunReport(makeStats({ startedAt: t, finishedAt: t })).durationSec).toBe(0);
    });

    it('clamps to zero when finishedAt is before startedAt', () => {
      const report = buildRunReport(
        makeStats({
          startedAt: new Date('2026-01-15T09:00:10.000Z'),
          finishedAt: new Date('2026-01-15T09:00:00.000Z'),
        }),
      );
      expect(report.durationSec).toBe(0);
      expect(report.markdown).toContain('| 0s |');
    });
  });

  describe('costUsd and DEVDIGEST_PRICE_PER_1K', () => {
    it('uses the configured price when it is a valid non-negative number', () => {
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0.01');
      const report = buildRunReport(makeStats());
      // 2000 tokens * 0.01 / 1k = 0.02
      expect(report.costUsd).toBe(0.02);
      expect(report.markdown).toContain('$0.0200');
    });

    it('accepts an explicit zero price', () => {
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0');
      expect(buildRunReport(makeStats()).costUsd).toBe(0);
    });

    it('treats an empty string as zero (Number("") === 0)', () => {
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '');
      expect(buildRunReport(makeStats()).costUsd).toBe(0);
    });

    it.each(['abc', '-1', 'Infinity', 'NaN'])('falls back to 0.002 for invalid value %j', (raw) => {
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', raw);
      expect(buildRunReport(makeStats()).costUsd).toBe(0.004);
    });

    it('rounds cost to 4 decimal places', () => {
      // 1234 tokens * 0.002 / 1k = 0.002468 -> 0.0025
      const report = buildRunReport(makeStats({ tokensIn: 1000, tokensOut: 234 }));
      expect(report.costUsd).toBe(0.0025);
      expect(report.markdown).toContain('| 1234 | $0.0025 |');
    });

    it('rounds tiny costs down to zero and still prints 4 decimals', () => {
      const report = buildRunReport(makeStats({ tokensIn: 1, tokensOut: 0 }));
      expect(report.costUsd).toBe(0);
      expect(report.markdown).toContain('| 1 | $0.0000 |');
    });

    it('reads the env var at call time, not at import time', () => {
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0.01');
      const first = buildRunReport(makeStats());
      vi.stubEnv('DEVDIGEST_PRICE_PER_1K', '0.1');
      const second = buildRunReport(makeStats());
      expect(first.costUsd).toBe(0.02);
      expect(second.costUsd).toBe(0.2);
    });
  });

  it('stamps generatedAt from the current clock in both the field and the markdown', () => {
    vi.setSystemTime(new Date('2027-03-04T05:06:07.890Z'));
    const report = buildRunReport(makeStats());
    expect(report.generatedAt).toBe('2027-03-04T05:06:07.890Z');
    expect(report.markdown.endsWith('_Generated 2027-03-04T05:06:07.890Z_')).toBe(true);
  });

  it('does not mutate the input stats', () => {
    const stats = makeStats();
    const copy = { ...stats, startedAt: new Date(stats.startedAt), finishedAt: new Date(stats.finishedAt) };
    buildRunReport(stats);
    expect(stats).toEqual(copy);
  });
});

describe('postReport', () => {
  const report: RunReport = {
    id: 'report-1',
    generatedAt: '2026-01-15T10:00:00.000Z',
    title: 'security on PR #42: clean',
    durationSec: 5,
    costUsd: 0,
    markdown: '## security on PR #42: clean',
  };

  it('throws and does not call fetch when DEVDIGEST_WEBHOOK_URL is unset', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(postReport(report)).rejects.toThrow('DEVDIGEST_WEBHOOK_URL is not set');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws when DEVDIGEST_WEBHOOK_URL is an empty string', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(postReport(report)).rejects.toThrow('DEVDIGEST_WEBHOOK_URL is not set');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs only id and markdown text as JSON to the webhook', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await postReport(report);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://hooks.example.test/devdigest');
    expect(init).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(init.body)).toEqual({ id: 'report-1', text: '## security on PR #42: clean' });
  });

  it.each([
    [true, 200],
    [false, 500],
    [false, 404],
  ])('returns %s for HTTP status %i', async (ok, status) => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, status }));

    await expect(postReport(report)).resolves.toBe(ok);
  });

  it('propagates network errors from fetch', async () => {
    vi.stubEnv('DEVDIGEST_WEBHOOK_URL', 'https://hooks.example.test/devdigest');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(postReport(report)).rejects.toThrow('fetch failed');
  });
});
