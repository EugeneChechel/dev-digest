/* helpers.ts — pure rules of the Configure run page (SPEC-24 AC-17, EC-12). */
import type { PrMeta } from "@devdigest/shared";

/** A PR is open unless it is merged or closed (`stale` PRs are still offered). */
export function isOpenPr(pr: Pick<PrMeta, "status">): boolean {
  return pr.status !== "merged" && pr.status !== "closed";
}

/** The PR number from `?pr=`, or null when absent or not a positive integer. */
export function parsePrParam(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}

/** Open PRs, plus the chosen one when it is not open (opened through a link). */
export function offeredPulls(pulls: PrMeta[], chosen: number | null): PrMeta[] {
  return pulls.filter((p) => isOpenPr(p) || p.number === chosen);
}
