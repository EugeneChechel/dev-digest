import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// Fixed "now" for every test; ISO with Z so the result is time-zone independent.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = STALE_AFTER_DAYS * DAY_MS;

/** Builds a fresh review created `ageMs` before the frozen NOW. */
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

  describe('open reviews', () => {
    it('is not stale when created just now', () => {
      // a review opened at this very moment is fresh
      expect(isReviewStale(review(0))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day threshold', () => {
      // the threshold is not reached until a full 7 days have passed
      expect(isReviewStale(review(STALE_MS - 1))).toBe(false);
    });

    it('is stale at exactly 7 days (threshold is inclusive)', () => {
      // "7 or more days ago" means exactly 7 days already counts as stale
      expect(isReviewStale(review(STALE_MS))).toBe(true);
    });

    it('is stale well past the threshold', () => {
      // a month-old open review is stale
      expect(isReviewStale(review(30 * DAY_MS))).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      // a negative age never counts as stale
      expect(isReviewStale(review(-DAY_MS))).toBe(false);
    });

    it('becomes stale once the clock crosses the threshold', () => {
      const r = review(STALE_MS - 1000);

      // one second before the threshold the review is still fresh
      expect(isReviewStale(r)).toBe(false);

      vi.advanceTimersByTime(1000);

      // after advancing the clock to exactly 7 days the same review is stale
      expect(isReviewStale(r)).toBe(true);
    });
  });

  describe('closed reviews', () => {
    it.each(['merged', 'dismissed'] as const)(
      'a %s review is never stale, however old',
      (status) => {
        // only open reviews can go stale; age is irrelevant once closed
        expect(isReviewStale(review(365 * DAY_MS, status))).toBe(false);
      },
    );

    it.each(['merged', 'dismissed'] as const)(
      'a %s review is not stale exactly at the threshold',
      (status) => {
        // the status check wins over the age check at the boundary too
        expect(isReviewStale(review(STALE_MS, status))).toBe(false);
      },
    );
  });

  it('uses a 7-day staleness window', () => {
    // the documented contract is 7 days; changing it must be deliberate
    expect(STALE_AFTER_DAYS).toBe(7);
  });
});
