/** T15 — `largestFitting` (shared by onboarding and brief): binary search over a monotone predicate. */
import { describe, it, expect } from 'vitest';
import { largestFitting } from '../src/modules/_shared/budget.js';

describe('largestFitting', () => {
  it('returns max when max fits, without probing below it', () => {
    const probed: number[] = [];
    expect(largestFitting(50, (n) => (probed.push(n), true))).toBe(50);
    expect(probed).toEqual([50]);
  });

  it('finds the exact boundary of a monotone predicate', () => {
    for (const edge of [0, 1, 7, 99]) {
      expect(largestFitting(100, (n) => n <= edge)).toBe(edge);
    }
  });

  it('max = 0 returns 0; nothing fitting (even 1) returns 0', () => {
    expect(largestFitting(0, () => false)).toBe(0);
    expect(largestFitting(10, () => false)).toBe(0);
  });
});
