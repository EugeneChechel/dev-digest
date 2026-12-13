import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = STALE_AFTER_DAYS * DAY_MS;
const NOW = new Date('2026-06-15T12:00:00.000Z');

function review(overrides: Partial<Review> = {}): Review {
  return {
    id: 'rev-1',
    createdAt: NOW,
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
    it('is not stale when created just now', () => {
      expect(isReviewStale(review({ createdAt: ago(0) }))).toBe(false);
    });

    it('is not stale one millisecond before the threshold', () => {
      expect(isReviewStale(review({ createdAt: ago(STALE_MS - 1) }))).toBe(false);
    });

    it('is stale exactly at the threshold (inclusive boundary)', () => {
      expect(isReviewStale(review({ createdAt: ago(STALE_MS) }))).toBe(true);
    });

    it('is stale one millisecond past the threshold', () => {
      expect(isReviewStale(review({ createdAt: ago(STALE_MS + 1) }))).toBe(true);
    });

    it('is not stale at 6 days and stale at 30 days', () => {
      expect(isReviewStale(review({ createdAt: ago(6 * DAY_MS) }))).toBe(false);
      expect(isReviewStale(review({ createdAt: ago(30 * DAY_MS) }))).toBe(true);
    });

    it('is not stale when createdAt is in the future (clock skew)', () => {
      expect(isReviewStale(review({ createdAt: new Date(NOW.getTime() + DAY_MS) }))).toBe(false);
    });

    it('becomes stale as the clock advances past the threshold', () => {
      const r = review({ createdAt: ago(0) });
      vi.advanceTimersByTime(STALE_MS - 1);
      expect(isReviewStale(r)).toBe(false);
      vi.advanceTimersByTime(1);
      expect(isReviewStale(r)).toBe(true);
    });

    it('compares absolute instants, so timezone offsets in the input do not matter', () => {
      const createdAt = new Date('2026-06-08T14:00:00.000+02:00'); // == 12:00Z, exactly 7 days
      expect(isReviewStale(review({ createdAt }))).toBe(true);
    });
  });

  describe.each(['merged', 'dismissed'] as const)('%s reviews', (status) => {
    it('are never stale, even when far older than the threshold', () => {
      expect(isReviewStale(review({ status, createdAt: ago(365 * DAY_MS) }))).toBe(false);
    });

    it('are not stale exactly at the threshold', () => {
      expect(isReviewStale(review({ status, createdAt: ago(STALE_MS) }))).toBe(false);
    });
  });

  it('does not mutate the review it is given', () => {
    const createdAt = ago(STALE_MS);
    const r = review({ createdAt });
    const before = structuredClone(r);
    isReviewStale(r);
    expect(r).toEqual(before);
    expect(r.createdAt.getTime()).toBe(createdAt.getTime());
  });
});
