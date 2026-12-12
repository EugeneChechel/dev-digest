import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// Frozen "now" for every test; ISO with Z so the result is time-zone independent.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = STALE_AFTER_DAYS * DAY_MS;

/** Builds a review created `ageMs` before the frozen NOW. */
function reviewAged(ageMs: number, status: Review['status'] = 'open'): Review {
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
      // a review opened at this very moment has no age and is fresh
      expect(isReviewStale(reviewAged(0))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day threshold', () => {
      // the threshold is not reached until the full 7 days have passed
      expect(isReviewStale(reviewAged(STALE_MS - 1))).toBe(false);
    });

    it('is stale at exactly 7 days old (inclusive boundary)', () => {
      // "7 or more days" means exactly 7 days already counts as stale
      expect(isReviewStale(reviewAged(STALE_MS))).toBe(true);
    });

    it('is stale well past the threshold', () => {
      // a review open for a month is stale
      expect(isReviewStale(reviewAged(30 * DAY_MS))).toBe(true);
    });

    it('is not stale when createdAt lies in the future (clock skew)', () => {
      // a negative age never crosses the threshold
      expect(isReviewStale(reviewAged(-DAY_MS))).toBe(false);
    });

    it('becomes stale as time passes, without changing the review', () => {
      const review = reviewAged(STALE_MS - DAY_MS);

      // six days old: still fresh
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(DAY_MS);

      // one day later the same review reaches 7 days and turns stale
      expect(isReviewStale(review)).toBe(true);
    });
  });

  describe('closed reviews', () => {
    it.each(['merged', 'dismissed'] as const)(
      'a %s review is never stale, however old',
      (status) => {
        // only open reviews can be stale; closed ones are ignored even past the threshold
        expect(isReviewStale(reviewAged(STALE_MS, status))).toBe(false);
        expect(isReviewStale(reviewAged(365 * DAY_MS, status))).toBe(false);
      },
    );
  });

  it('uses a 7-day threshold', () => {
    // the documented staleness window is 7 days
    expect(STALE_AFTER_DAYS).toBe(7);
  });
});
