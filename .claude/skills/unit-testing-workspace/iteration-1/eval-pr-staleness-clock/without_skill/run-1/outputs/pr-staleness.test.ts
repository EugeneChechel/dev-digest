import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ageInDays,
  STALE_AFTER_DAYS,
  staleOpenPrs,
  waitUntil,
  type PrSummary,
} from '../../src/modules/_eval/pr-staleness.js';

// Fixed "now" so every date-based assertion is deterministic.
const NOW = new Date('2026-12-09T12:00:00.000Z');
const DAY_MS = 86_400_000;

/** ISO timestamp `ms` milliseconds before NOW. */
function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString();
}

function pr(overrides: Partial<PrSummary> & Pick<PrSummary, 'number'>): PrSummary {
  return {
    title: `PR #${overrides.number}`,
    state: 'open',
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ageInDays', () => {
  it('returns 0 for a timestamp equal to now', () => {
    expect(ageInDays(NOW.toISOString())).toBe(0);
  });

  it('returns whole days elapsed', () => {
    expect(ageInDays(ago(3 * DAY_MS))).toBe(3);
  });

  it('floors partial days (one millisecond short of a day is still 0)', () => {
    expect(ageInDays(ago(DAY_MS - 1))).toBe(0);
    expect(ageInDays(ago(14 * DAY_MS - 1))).toBe(13);
  });

  it('counts exactly 24h as one day', () => {
    expect(ageInDays(ago(DAY_MS))).toBe(1);
  });

  it('respects timezone offsets in the input', () => {
    // 2026-12-08T14:00:00+02:00 === 2026-12-08T12:00:00Z, exactly one day before NOW.
    expect(ageInDays('2026-12-08T14:00:00+02:00')).toBe(1);
  });

  it('returns a negative value for timestamps in the future', () => {
    // floor(-0.5) === -1
    expect(ageInDays(new Date(NOW.getTime() + DAY_MS / 2).toISOString())).toBe(-1);
  });

  it('returns NaN for an unparseable date', () => {
    expect(ageInDays('not-a-date')).toBeNaN();
  });

  it('tracks the clock as time moves forward', () => {
    const updatedAt = NOW.toISOString();
    vi.setSystemTime(new Date(NOW.getTime() + 2 * DAY_MS));
    expect(ageInDays(updatedAt)).toBe(2);
  });
});

describe('staleOpenPrs', () => {
  it('uses a 14-day threshold', () => {
    expect(STALE_AFTER_DAYS).toBe(14);
  });

  it('returns an empty array for no input', () => {
    expect(staleOpenPrs([])).toEqual([]);
  });

  it('includes an open PR exactly at the threshold and excludes one just below it', () => {
    const atThreshold = pr({ number: 1, updatedAt: ago(STALE_AFTER_DAYS * DAY_MS) });
    const justBelow = pr({ number: 2, updatedAt: ago(STALE_AFTER_DAYS * DAY_MS - 1) });

    expect(staleOpenPrs([atThreshold, justBelow]).map((p) => p.number)).toEqual([1]);
  });

  it('ignores closed and merged PRs no matter how old they are', () => {
    const old = ago(100 * DAY_MS);
    const prs = [
      pr({ number: 1, state: 'closed', updatedAt: old }),
      pr({ number: 2, state: 'merged', updatedAt: old }),
      pr({ number: 3, state: 'open', updatedAt: old }),
    ];

    expect(staleOpenPrs(prs).map((p) => p.number)).toEqual([3]);
  });

  it('ignores PRs with an unparseable updatedAt', () => {
    expect(staleOpenPrs([pr({ number: 1, updatedAt: 'garbage' })])).toEqual([]);
  });

  it('sorts stale PRs oldest first', () => {
    const prs = [
      pr({ number: 1, updatedAt: ago(20 * DAY_MS) }),
      pr({ number: 2, updatedAt: ago(60 * DAY_MS) }),
      pr({ number: 3, updatedAt: ago(15 * DAY_MS) }),
      pr({ number: 4, updatedAt: ago(1 * DAY_MS) }), // fresh, filtered out
    ];

    expect(staleOpenPrs(prs).map((p) => p.number)).toEqual([2, 1, 3]);
  });

  it('does not mutate the input array', () => {
    const prs = [
      pr({ number: 1, updatedAt: ago(15 * DAY_MS) }),
      pr({ number: 2, updatedAt: ago(30 * DAY_MS) }),
    ];
    const snapshot = prs.map((p) => p.number);

    const result = staleOpenPrs(prs);

    expect(prs.map((p) => p.number)).toEqual(snapshot);
    expect(result).not.toBe(prs);
  });

  it('returns the original PR objects unchanged', () => {
    const stale = pr({ number: 7, title: 'Old work', updatedAt: ago(30 * DAY_MS) });
    const [only] = staleOpenPrs([stale]);
    expect(only).toBe(stale);
  });

  it('becomes stale once the clock passes the threshold', () => {
    const p = pr({ number: 1, updatedAt: ago(13 * DAY_MS) });
    expect(staleOpenPrs([p])).toEqual([]);

    vi.setSystemTime(new Date(NOW.getTime() + DAY_MS));
    expect(staleOpenPrs([p])).toEqual([p]);
  });
});

describe('waitUntil', () => {
  it('resolves true immediately when the first check passes, without scheduling a timer', async () => {
    const check = vi.fn().mockResolvedValue(true);

    await expect(waitUntil(check)).resolves.toBe(true);
    expect(check).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('polls at the given interval until the check passes', async () => {
    const check = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);

    const promise = waitUntil(check, { intervalMs: 1_000, timeoutMs: 10_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(check).toHaveBeenCalledTimes(1);

    // Not yet: the next poll is due at exactly 1000ms.
    await vi.advanceTimersByTimeAsync(999);
    expect(check).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(check).toHaveBeenCalledTimes(3);

    await expect(promise).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves false once the next poll would overshoot the timeout', async () => {
    const check = vi.fn().mockResolvedValue(false);
    let settled: boolean | undefined;

    const promise = waitUntil(check, { intervalMs: 1_000, timeoutMs: 3_000 }).then((v) => {
      settled = v;
      return v;
    });

    // Checks run at t=0, 1000, 2000, 3000; at t=3000 the next poll (4000) is past the deadline.
    await vi.advanceTimersByTimeAsync(2_999);
    expect(settled).toBeUndefined();
    expect(check).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses defaults of a 5s interval and 60s timeout', async () => {
    const check = vi.fn().mockResolvedValue(false);
    const promise = waitUntil(check);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    // t = 0, 5s, ..., 60s → 13 checks, then gives up.
    await expect(promise).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(13);
  });

  it('checks exactly once when the timeout is shorter than the interval', async () => {
    const check = vi.fn().mockResolvedValue(false);

    const promise = waitUntil(check, { intervalMs: 5_000, timeoutMs: 1_000 });
    await expect(promise).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('can still succeed on the final allowed poll', async () => {
    const check = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);

    const promise = waitUntil(check, { intervalMs: 1_000, timeoutMs: 2_000 });
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(promise).resolves.toBe(true);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('rejects with the error when the check rejects, and stops polling', async () => {
    const boom = new Error('github down');
    const check = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(boom)
      .mockResolvedValue(true);

    const promise = waitUntil(check, { intervalMs: 1_000, timeoutMs: 10_000 });
    const assertion = expect(promise).rejects.toBe(boom);

    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;

    await vi.advanceTimersByTimeAsync(10_000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects when the check throws synchronously', async () => {
    const boom = new Error('sync failure');
    const check = vi.fn(() => {
      throw boom;
    });

    await expect(waitUntil(check)).rejects.toBe(boom);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('waits for a slow check to settle before scheduling the next poll', async () => {
    let release!: (v: boolean) => void;
    const check = vi
      .fn<() => Promise<boolean>>()
      .mockImplementationOnce(() => new Promise<boolean>((r) => (release = r)))
      .mockResolvedValue(true);

    const promise = waitUntil(check, { intervalMs: 1_000, timeoutMs: 10_000 });

    // The first check is still pending, so no poll timer exists yet.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    release(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1_000);
    await expect(promise).resolves.toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
