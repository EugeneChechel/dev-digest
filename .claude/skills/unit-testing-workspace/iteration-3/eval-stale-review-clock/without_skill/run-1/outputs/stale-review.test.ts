import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-09T12:00:00.000Z');

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'rev-1',
    createdAt: new Date(NOW.getTime()),
    status: 'open',
    ...overrides,
  };
}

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
    it('is not stale when just created', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(0) }))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day threshold', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(7 * DAY_MS - 1) }))).toBe(false);
    });

    it('is stale exactly at the 7-day threshold (inclusive)', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(7 * DAY_MS) }))).toBe(true);
    });

    it('is stale one millisecond after the threshold', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(7 * DAY_MS + 1) }))).toBe(true);
    });

    it('is stale long after the threshold', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(365 * DAY_MS) }))).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      expect(isReviewStale(makeReview({ createdAt: ago(-DAY_MS) }))).toBe(false);
    });

    it('becomes stale as the clock advances past the threshold', () => {
      const review = makeReview({ createdAt: ago(0) });
      // Fresh review: not stale.
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(7 * DAY_MS - 1);
      // One ms short of 7 days: still not stale.
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(1);
      // Exactly 7 days: stale.
      expect(isReviewStale(review)).toBe(true);
    });
  });

  describe('closed reviews', () => {
    it.each(['merged', 'dismissed'] as const)(
      'is never stale when status is %s, even if very old',
      (status) => {
        expect(isReviewStale(makeReview({ status, createdAt: ago(30 * DAY_MS) }))).toBe(false);
      },
    );

    it.each(['merged', 'dismissed'] as const)(
      'is not stale when status is %s and exactly at the threshold',
      (status) => {
        expect(isReviewStale(makeReview({ status, createdAt: ago(7 * DAY_MS) }))).toBe(false);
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
