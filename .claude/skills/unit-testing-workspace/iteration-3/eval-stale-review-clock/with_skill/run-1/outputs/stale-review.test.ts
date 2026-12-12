import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// Frozen "now" for every test: isReviewStale reads Date.now(), so the clock is an I/O boundary.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = STALE_AFTER_DAYS * DAY_MS;

/** Builds a fresh review created `ageMs` before the frozen NOW. */
function review(ageMs: number, status: Review['status'] = 'open'): Review {
  return { id: 'rev-1', createdAt: new Date(NOW.getTime() - ageMs), status };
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
    // the documented threshold is seven days
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  describe('open reviews', () => {
    it('is not stale when created just now', () => {
      // a brand-new open review is fresh
      expect(isReviewStale(review(0))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day mark', () => {
      // an open review younger than 7 days, even by 1 ms, is still fresh
      expect(isReviewStale(review(STALE_MS - 1))).toBe(false);
    });

    it('is stale at exactly 7 days old (inclusive boundary)', () => {
      // "7 or more days" includes the exact 7-day mark
      expect(isReviewStale(review(STALE_MS))).toBe(true);
    });

    it('is stale well past the threshold', () => {
      // an open review a month old is stale
      expect(isReviewStale(review(30 * DAY_MS))).toBe(true);
    });

    it('is not stale when createdAt lies in the future', () => {
      // a review dated after "now" (clock skew) has negative age and is not stale
      expect(isReviewStale(review(-DAY_MS))).toBe(false);
    });

    it('becomes stale as time passes without the review changing', () => {
      const r = review(6 * DAY_MS);

      // six days old: still fresh
      expect(isReviewStale(r)).toBe(false);

      vi.advanceTimersByTime(DAY_MS);

      // one more day elapses: the same review reaches 7 days and turns stale
      expect(isReviewStale(r)).toBe(true);
    });
  });

  describe('closed reviews', () => {
    it.each(['merged', 'dismissed'] as const)(
      'a %s review is never stale, however old',
      (status) => {
        // only open reviews can be stale; old merged/dismissed ones are not
        expect(isReviewStale(review(30 * DAY_MS, status))).toBe(false);
        // the same holds right at the threshold
        expect(isReviewStale(review(STALE_MS, status))).toBe(false);
      },
    );
  });
});
