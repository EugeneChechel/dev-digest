import slugify from 'slugify';

/**
 * Suggest a local branch name for checking out a PR, e.g. `pr-42-add-rate-limiting`.
 * Used by the "Check out locally" hint on the PR page.
 */
export function suggestBranchName(prNumber: number, title: string): string {
  const slug = slugify(title, { lower: true, strict: true });
  // keep branch names short enough for terminals
  return `pr-${prNumber}-${slug.slice(0, 40)}`;
}

/** Parse the PR number back out of a branch created by suggestBranchName. */
export function prNumberFromBranch(branch: string): number {
  const match = branch.match(/pr-(\d+)/);
  return Number(match![1]);
}
