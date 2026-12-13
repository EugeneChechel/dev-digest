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
    createdAt: new Date(NOW.getTime()),
    status: 'open',
    ...overrides,
  };
}

function ageOf(ms: number): Date {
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
    it('is not stale when just created', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(0) }))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day boundary', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(7 * DAY_MS - 1) }))).toBe(false);
    });

    it('is stale exactly at the 7-day boundary (inclusive)', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(7 * DAY_MS) }))).toBe(true);
    });

    it('is stale one millisecond after the 7-day boundary', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(7 * DAY_MS + 1) }))).toBe(true);
    });

    it('is stale when much older than the threshold', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(365 * DAY_MS) }))).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      expect(isReviewStale(makeReview({ createdAt: ageOf(-DAY_MS) }))).toBe(false);
    });

    it('becomes stale as time passes without the review changing', () => {
      const review = makeReview({ createdAt: ageOf(6 * DAY_MS) });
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
        expect(isReviewStale(makeReview({ status, createdAt: ageOf(30 * DAY_MS) }))).toBe(false);
      },
    );

    it.each(['merged', 'dismissed'] as const)(
      'is not stale when status is %s exactly at the boundary',
      (status) => {
        expect(isReviewStale(makeReview({ status, createdAt: ageOf(7 * DAY_MS) }))).toBe(false);
      },
    );
  });

  it('does not mutate the review', () => {
    const createdAt = ageOf(10 * DAY_MS);
    const review = makeReview({ createdAt });
    const snapshot = { ...review, createdAt: new Date(createdAt.getTime()) };

    isReviewStale(review);

    expect(review).toEqual(snapshot);
  });
});
