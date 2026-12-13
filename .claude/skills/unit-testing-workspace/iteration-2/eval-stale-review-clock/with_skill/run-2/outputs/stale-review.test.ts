import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReviewStale,
  STALE_AFTER_DAYS,
  type Review,
} from '../../src/modules/_eval/stale-review.js';

// Frozen "now" for every test: ISO with Z so the result is time-zone independent.
const NOW = new Date('2026-01-15T10:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

/** Fresh review built per test; `ageMs` is how long before NOW it was created. */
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
    // the documented threshold is 7 days
    expect(STALE_AFTER_DAYS).toBe(7);
  });

  it('treats an open review created just now as fresh', () => {
    // a brand-new open review is not stale
    expect(isReviewStale(review(0))).toBe(false);
  });

  it('treats an open review one millisecond short of 7 days as fresh', () => {
    // the threshold is not reached until the full 7 days have passed
    expect(isReviewStale(review(7 * DAY_MS - 1))).toBe(false);
  });

  it('treats an open review exactly 7 days old as stale', () => {
    // "7 or more days" is inclusive: exactly 7 days already counts as stale
    expect(isReviewStale(review(7 * DAY_MS))).toBe(true);
  });

  it('treats an open review well past 7 days as stale', () => {
    // an open review left for 30 days is stale
    expect(isReviewStale(review(30 * DAY_MS))).toBe(true);
  });

  it.each(['merged', 'dismissed'] as const)(
    'never treats a %s review as stale, however old',
    (status) => {
      // only open reviews can go stale; closed ones are never flagged
      expect(isReviewStale(review(30 * DAY_MS, status))).toBe(false);
    },
  );

  it('treats a review dated in the future as fresh', () => {
    // a createdAt ahead of the clock (clock skew) is not stale
    expect(isReviewStale(review(-DAY_MS))).toBe(false);
  });

  it('becomes stale once the clock crosses the 7-day mark', () => {
    const r = review(6 * DAY_MS);

    // at 6 days the open review is still fresh
    expect(isReviewStale(r)).toBe(false);

    vi.advanceTimersByTime(DAY_MS - 1);
    // one millisecond before the 7-day mark it is still fresh
    expect(isReviewStale(r)).toBe(false);

    vi.advanceTimersByTime(1);
    // at exactly 7 days of age the same review turns stale
    expect(isReviewStale(r)).toBe(true);
  });
});
