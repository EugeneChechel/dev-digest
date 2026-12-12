import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STALE_AFTER_DAYS,
  isReviewStale,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// Frozen "now" for every test; ISO with Z so the result is time-zone independent.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

/** A review created `ageMs` before the frozen NOW. */
function review(ageMs: number, status: Review['status'] = 'open'): Review {
  return { id: 'r-1', createdAt: new Date(NOW.getTime() - ageMs), status };
}

describe('isReviewStale', () => {
  beforeEach(() => {
    // isReviewStale reads Date.now() and takes no clock parameter, so freeze the system clock.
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

  it('treats an open review created exactly 7 days ago as stale (inclusive boundary)', () => {
    // reaching the threshold is enough: the comparison is >=, not >
    expect(isReviewStale(review(7 * DAY_MS))).toBe(true);
  });

  it('does not treat an open review 1 ms short of 7 days as stale', () => {
    // just under the threshold the review is still fresh
    expect(isReviewStale(review(7 * DAY_MS - 1))).toBe(false);
  });

  it('treats an open review older than 7 days as stale', () => {
    // well past the threshold an open review is stale
    expect(isReviewStale(review(30 * DAY_MS))).toBe(true);
  });

  it('does not treat a freshly created open review as stale', () => {
    // a review created right now has age 0 and is fresh
    expect(isReviewStale(review(0))).toBe(false);
  });

  it('does not treat an open review created in the future as stale', () => {
    // clock skew (createdAt ahead of now) gives a negative age, never stale
    expect(isReviewStale(review(-DAY_MS))).toBe(false);
  });

  it.each(['merged', 'dismissed'] as const)(
    'never treats a %s review as stale, however old',
    (status) => {
      // only open reviews can go stale; closed ones are excluded regardless of age
      expect(isReviewStale(review(30 * DAY_MS, status))).toBe(false);
    },
  );

  it('becomes stale once the clock crosses the 7-day mark', () => {
    const r = review(7 * DAY_MS - 1000);

    // one second before the threshold the review is still fresh
    expect(isReviewStale(r)).toBe(false);

    vi.advanceTimersByTime(1000);

    // after advancing the frozen clock to exactly 7 days, the same review is stale
    expect(isReviewStale(r)).toBe(true);
  });

  it('does not mutate the review it inspects', () => {
    const r = review(10 * DAY_MS);
    const before = { ...r, createdAt: new Date(r.createdAt.getTime()) };

    isReviewStale(r);

    // the check is a pure read: id, status and createdAt stay unchanged
    expect(r).toEqual(before);
  });
});
