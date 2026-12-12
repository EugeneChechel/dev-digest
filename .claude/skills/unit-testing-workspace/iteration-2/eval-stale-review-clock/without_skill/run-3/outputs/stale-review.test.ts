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
    id: 'review-1',
    createdAt: new Date(NOW.getTime()),
    status: 'open',
    ...overrides,
  };
}

function ageBy(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

describe('isReviewStale', () => {
  beforeEach(() => {
    // Freeze the clock so Date.now() is deterministic.
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses a 7-day threshold', () => {
    // The threshold constant is part of the contract documented on the function.
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  describe('open reviews', () => {
    it('is not stale when created just now', () => {
      // A brand-new open review has age 0 and is fresh.
      expect(isReviewStale(makeReview({ createdAt: ageBy(0) }))).toBe(false);
    });

    it('is not stale one millisecond before the 7-day mark', () => {
      // Age strictly below the threshold must not count as stale.
      expect(
        isReviewStale(makeReview({ createdAt: ageBy(STALE_AFTER_DAYS * DAY_MS - 1) })),
      ).toBe(false);
    });

    it('is stale exactly at the 7-day mark (inclusive boundary)', () => {
      // "7 or more days" — the boundary itself is stale.
      expect(
        isReviewStale(makeReview({ createdAt: ageBy(STALE_AFTER_DAYS * DAY_MS) })),
      ).toBe(true);
    });

    it('is stale well past the threshold', () => {
      // A 30-day-old open review is stale.
      expect(isReviewStale(makeReview({ createdAt: ageBy(30 * DAY_MS) }))).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      // Negative age is below the threshold, so not stale.
      expect(isReviewStale(makeReview({ createdAt: ageBy(-DAY_MS) }))).toBe(false);
    });

    it('becomes stale as time passes', () => {
      const review = makeReview({ createdAt: ageBy(6 * DAY_MS) });
      // At 6 days old the review is still fresh.
      expect(isReviewStale(review)).toBe(false);

      vi.advanceTimersByTime(DAY_MS);
      // After advancing the clock one day it reaches 7 days and is stale.
      expect(isReviewStale(review)).toBe(true);
    });
  });

  describe.each(['merged', 'dismissed'] as const)('%s reviews', (status) => {
    it('is never stale, even when old', () => {
      // Only open reviews can be stale, regardless of age.
      expect(isReviewStale(makeReview({ status, createdAt: ageBy(365 * DAY_MS) }))).toBe(false);
    });

    it('is not stale at the exact threshold', () => {
      // Status check wins over the age check at the boundary too.
      expect(
        isReviewStale(makeReview({ status, createdAt: ageBy(STALE_AFTER_DAYS * DAY_MS) })),
      ).toBe(false);
    });
  });

  it('does not mutate the review', () => {
    const createdAt = ageBy(10 * DAY_MS);
    const review = makeReview({ createdAt });
    const snapshot = { ...review, createdAt: new Date(createdAt.getTime()) };
    isReviewStale(review);
    // The function is a pure predicate and leaves its input untouched.
    expect(review).toEqual(snapshot);
  });
});
