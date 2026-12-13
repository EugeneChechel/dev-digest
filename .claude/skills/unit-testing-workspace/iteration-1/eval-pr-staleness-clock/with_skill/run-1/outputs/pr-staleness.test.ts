import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STALE_AFTER_DAYS,
  ageInDays,
  staleOpenPrs,
  waitUntil,
  type PrSummary,
} from '../../src/modules/_eval/pr-staleness.js';

// Frozen "now" for every test: ISO with Z so the machine's time zone is irrelevant.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 86_400_000;

/** ISO timestamp `days` (may be fractional) before the frozen clock. */
function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY_MS).toISOString();
}

function pr(overrides: Partial<PrSummary> & Pick<PrSummary, 'number'>): PrSummary {
  return {
    title: `PR #${overrides.number}`,
    state: 'open',
    updatedAt: daysAgo(0),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ageInDays', () => {
  it('returns 0 for a PR updated at this very moment', () => {
    // a PR touched right now has no age
    expect(ageInDays(NOW.toISOString())).toBe(0);
  });

  it('counts only whole days (rounds down a partial day)', () => {
    // 13 days and 23h59m is still 13 full days old, not 14
    expect(ageInDays(new Date(NOW.getTime() - 14 * DAY_MS + 60_000).toISOString())).toBe(13);

    // exactly 14 days is 14 full days
    expect(ageInDays(daysAgo(14))).toBe(14);
  });

  it('follows the clock when time moves forward', () => {
    const updatedAt = daysAgo(1);
    vi.setSystemTime(new Date(NOW.getTime() + 2 * DAY_MS));

    // the same PR is older once the clock advances two days
    expect(ageInDays(updatedAt)).toBe(3);
  });

  it('treats an offset timestamp as the same instant as its UTC form', () => {
    // 2026-01-01T12:00:00+02:00 is 10:00Z, exactly 14 days before NOW
    expect(ageInDays('2026-01-01T12:00:00+02:00')).toBe(14);
  });
});

describe('staleOpenPrs', () => {
  it('uses a 14-day staleness threshold', () => {
    // the documented threshold is two weeks
    expect(STALE_AFTER_DAYS).toBe(14);
  });

  it('includes an open PR exactly at the threshold and excludes one just under it', () => {
    const atThreshold = pr({ number: 1, updatedAt: daysAgo(STALE_AFTER_DAYS) });
    const justUnder = pr({
      number: 2,
      updatedAt: new Date(NOW.getTime() - STALE_AFTER_DAYS * DAY_MS + 1).toISOString(),
    });

    // the threshold is inclusive: 14 full days is stale, 1 ms less is not
    expect(staleOpenPrs([atThreshold, justUnder]).map((p) => p.number)).toEqual([1]);
  });

  it('ignores closed and merged PRs however old they are', () => {
    const prs = [
      pr({ number: 1, state: 'closed', updatedAt: daysAgo(100) }),
      pr({ number: 2, state: 'merged', updatedAt: daysAgo(100) }),
      pr({ number: 3, state: 'open', updatedAt: daysAgo(100) }),
    ];

    // only open PRs can be stale
    expect(staleOpenPrs(prs).map((p) => p.number)).toEqual([3]);
  });

  it('orders stale PRs from the least recently updated to the most recent', () => {
    const prs = [
      pr({ number: 10, updatedAt: daysAgo(20) }),
      pr({ number: 11, updatedAt: daysAgo(45) }),
      pr({ number: 12, updatedAt: daysAgo(3) }),
      pr({ number: 13, updatedAt: daysAgo(30) }),
    ];

    // the oldest stale PR comes first; the fresh one is dropped
    expect(staleOpenPrs(prs).map((p) => p.number)).toEqual([11, 13, 10]);
  });

  it('returns an empty list when nothing is stale and leaves the input untouched', () => {
    const prs = [pr({ number: 1, updatedAt: daysAgo(1) }), pr({ number: 2, updatedAt: daysAgo(5) })];
    const before = prs.map((p) => p.number);

    // no PR has crossed the threshold
    expect(staleOpenPrs(prs)).toEqual([]);

    // the caller's array keeps its order and contents
    expect(prs.map((p) => p.number)).toEqual(before);
  });

  it('becomes stale once the clock passes the threshold', () => {
    const prs = [pr({ number: 7, updatedAt: daysAgo(13) })];

    // 13 days old is not stale yet
    expect(staleOpenPrs(prs)).toEqual([]);

    vi.setSystemTime(new Date(NOW.getTime() + DAY_MS));

    // one day later the same PR is reported as stale
    expect(staleOpenPrs(prs).map((p) => p.number)).toEqual([7]);
  });
});

describe('waitUntil', () => {
  /** Tracks whether the promise has settled, without awaiting it. */
  function track<T>(promise: Promise<T>) {
    const state: { settled: boolean; value?: T } = { settled: false };
    promise.then(
      (value) => {
        state.settled = true;
        state.value = value;
      },
      () => {
        state.settled = true;
      },
    );
    return state;
  }

  it('resolves true right away when the first check passes', async () => {
    const check = vi.fn(async () => true);

    // a condition that already holds needs no waiting
    await expect(waitUntil(check)).resolves.toBe(true);

    // it was checked exactly once
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('polls on the interval until the check passes', async () => {
    const check = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    check.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const result = waitUntil(check, { intervalMs: 1_000, timeoutMs: 10_000 });
    const state = track(result);
    await vi.advanceTimersByTimeAsync(0);

    // the first check happens immediately, without waiting an interval
    expect(check).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);

    // no second check before the interval has elapsed
    expect(check).toHaveBeenCalledTimes(1);
    expect(state.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1_001);

    // the third check (at 2 s) passes and the wait resolves true
    expect(check).toHaveBeenCalledTimes(3);
    await expect(result).resolves.toBe(true);

    await vi.advanceTimersByTimeAsync(10_000);

    // polling stops once the condition holds
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('resolves false at the default 60 s timeout, polling every 5 s', async () => {
    const check = vi.fn(async () => false);

    const result = waitUntil(check);
    const state = track(result);
    await vi.advanceTimersByTimeAsync(59_999);

    // still waiting just before the deadline
    expect(state.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    // gives up with false at the deadline instead of rejecting
    await expect(result).resolves.toBe(false);

    // checked at 0, 5 s, ..., 60 s: 13 attempts
    expect(check).toHaveBeenCalledTimes(13);

    await vi.advanceTimersByTimeAsync(60_000);

    // no further polling after giving up
    expect(check).toHaveBeenCalledTimes(13);
  });

  it('does not schedule a check that would land past a custom timeout', async () => {
    const check = vi.fn(async () => false);

    const result = waitUntil(check, { intervalMs: 1_000, timeoutMs: 2_500 });
    await vi.advanceTimersByTimeAsync(2_000);

    // the next check (3 s) would exceed the 2.5 s deadline, so it resolves false after the 2 s check
    await expect(result).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('rejects with the check error and stops polling', async () => {
    const boom = new Error('github unreachable');
    const check = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockRejectedValueOnce(boom);

    const result = waitUntil(check, { intervalMs: 1_000, timeoutMs: 10_000 });
    // attach the handler before time advances, so the rejection is never unhandled
    const rejection = expect(result).rejects.toBe(boom);
    await vi.advanceTimersByTimeAsync(1_000);

    // a failing check surfaces its own error rather than resolving false
    await rejection;

    await vi.advanceTimersByTimeAsync(10_000);

    // no more checks after the failure
    expect(check).toHaveBeenCalledTimes(2);
  });
});
