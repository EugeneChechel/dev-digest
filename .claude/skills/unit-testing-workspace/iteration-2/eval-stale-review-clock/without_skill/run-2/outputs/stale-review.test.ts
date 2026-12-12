import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-06-15T12:00:00.000Z');

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'rev-1',
    createdAt: new Date(NOW.getTime() - DAY_MS),
    status: 'open',
    ...overrides,
  };
}

/** createdAt that is `ms` milliseconds before the frozen NOW. */
function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe('isReviewStale', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses a 7-day threshold', () => {
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  describe('open reviews', () => {
    it('is not stale when created just now', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(0) }))).toBe(false);
    });

    it('is not stale when 1 ms short of the threshold', () => {
      const review = makeReview({ createdAt: ago(STALE_AFTER_DAYS * DAY_MS - 1) });
      expect(isReviewStale(review)).toBe(false);
    });

    it('is stale exactly at the threshold (inclusive boundary)', () => {
      const review = makeReview({ createdAt: ago(STALE_AFTER_DAYS * DAY_MS) });
      expect(isReviewStale(review)).toBe(true);
    });

    it('is stale well past the threshold', () => {
      const review = makeReview({ createdAt: ago(30 * DAY_MS) });
      expect(isReviewStale(review)).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      const review = makeReview({ createdAt: new Date(NOW.getTime() + DAY_MS) });
      expect(isReviewStale(review)).toBe(false);
    });

    it('becomes stale as the clock advances past the threshold', () => {
      const review = makeReview({ createdAt: ago(6 * DAY_MS) });
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(DAY_MS - 1);
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(1);
      expect(isReviewStale(review)).toBe(true);
    });
  });

  describe('non-open reviews', () => {
    it.each(['merged', 'dismissed'] as const)(
      'is never stale when status is %s, even if old',
      (status) => {
        const review = makeReview({ status, createdAt: ago(365 * DAY_MS) });
        expect(isReviewStale(review)).toBe(false);
      },
    );

    it.each(['merged', 'dismissed'] as const)(
      'is not stale when status is %s exactly at the threshold',
      (status) => {
        const review = makeReview({ status, createdAt: ago(STALE_AFTER_DAYS * DAY_MS) });
        expect(isReviewStale(review)).toBe(false);
      },
    );
  });

  it('does not mutate the review', () => {
    const createdAt = ago(10 * DAY_MS);
    const review = makeReview({ createdAt });
    const snapshot = { ...review, createdAt: new Date(createdAt.getTime()) };

    isReviewStale(review);

    expect(review).toEqual(snapshot);
  });
});
