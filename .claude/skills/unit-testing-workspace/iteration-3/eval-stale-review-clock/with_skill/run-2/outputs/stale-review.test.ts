import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// isReviewStale reads Date.now(), so every test runs on a frozen clock.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

/** Builds a fresh review created `ageMs` before NOW. */
function review(ageMs: number, status: Review['status'] = 'open'): Review {
  return {
    id: 'rev-1',
    createdAt: new Date(NOW.getTime() - ageMs),
    status,
  };
}

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses a 7-day staleness threshold', () => {
    // the documented contract is "7 or more days"
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  it('treats an open review created exactly 7 days ago as stale (inclusive bound)', () => {
    // the boundary itself counts as stale (>=, not >)
    expect(isReviewStale(review(7 * DAY_MS))).toBe(true);
  });

  it('does not treat an open review 1 ms younger than 7 days as stale', () => {
    // one millisecond before the threshold the review is still fresh
    expect(isReviewStale(review(7 * DAY_MS - 1))).toBe(false);
  });

  it('treats an open review older than 7 days as stale', () => {
    // well past the threshold the review is stale
    expect(isReviewStale(review(30 * DAY_MS))).toBe(true);
  });

  it('does not treat a just-created open review as stale', () => {
    // a review created right now has zero age
    expect(isReviewStale(review(0))).toBe(false);
  });

  it('does not treat an open review with a future createdAt as stale', () => {
    // negative age (clock skew) never counts as stale
    expect(isReviewStale(review(-DAY_MS))).toBe(false);
  });

  it.each(['merged', 'dismissed'] as const)(
    'never treats a %s review as stale, however old',
    (status) => {
      // only open reviews can go stale; closed ones are excluded regardless of age
      expect(isReviewStale(review(365 * DAY_MS, status))).toBe(false);
    },
  );

  it('flips an open review to stale once the clock crosses the 7-day mark', () => {
    const r = review(6 * DAY_MS);

    // at 6 days old the review is still fresh
    expect(isReviewStale(r)).toBe(false);

    vi.advanceTimersByTime(DAY_MS - 1);
    // 1 ms short of 7 days it is still fresh
    expect(isReviewStale(r)).toBe(false);

    vi.advanceTimersByTime(1);
    // reaching exactly 7 days makes it stale, judged against the current clock
    expect(isReviewStale(r)).toBe(true);
  });

  it('does not mutate the review it inspects', () => {
    const r = review(10 * DAY_MS);
    const before = { ...r, createdAt: new Date(r.createdAt.getTime()) };

    isReviewStale(r);

    // the check is a pure read: input review is left unchanged
    expect(r).toEqual(before);
  });
});
