import { describe, expect, it } from 'vitest';
import { prNumberFromBranch, suggestBranchName } from '../src/modules/pulls/index.js';

describe('suggestBranchName', () => {
  it('slugifies the title after the PR number', () => {
    expect(suggestBranchName(42, 'Add rate limiting!')).toBe('pr-42-add-rate-limiting');
  });

  it('round-trips the PR number', () => {
    expect(prNumberFromBranch(suggestBranchName(7, 'Fix bug'))).toBe(7);
  });
});
