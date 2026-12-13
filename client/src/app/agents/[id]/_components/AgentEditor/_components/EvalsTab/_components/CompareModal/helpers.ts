/* Pure rules of the Compare modal (SPEC-22 AC-33…AC-39). */
import type { EvalCompare, EvalCompareLabel, EvalRunConfig } from "@devdigest/shared";

export interface PromptLine {
  kind: "same" | "added" | "removed";
  text: string;
}

/** LCS table size above which the diff is skipped (keeps the modal responsive on huge prompts). */
const MAX_LCS_CELLS = 4_000_000;

/** Line diff of two system prompts (LCS by lines): `+` lines are new, `-` lines are old. */
export function promptLineDiff(oldText: string, newText: string): PromptLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  if (a.length * b.length > MAX_LCS_CELLS) {
    return [
      ...a.map((text) => ({ kind: "removed" as const, text })),
      ...b.map((text) => ({ kind: "added" as const, text })),
    ];
  }
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: PromptLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push({ kind: "removed", text: a[i++]! });
    } else {
      out.push({ kind: "added", text: b[j++]! });
    }
  }
  while (i < n) out.push({ kind: "removed", text: a[i++]! });
  while (j < m) out.push({ kind: "added", text: b[j++]! });
  return out;
}

export function hasPromptChange(lines: readonly PromptLine[]): boolean {
  return lines.some((l) => l.kind !== "same");
}

/** Case names with the given compare label. */
export function casesWithLabel(compare: EvalCompare, label: EvalCompareLabel): string[] {
  return compare.cases.filter((c) => c.label === label).map((c) => c.name);
}

export function countLabel(compare: EvalCompare, label: EvalCompareLabel): number {
  return compare.cases.filter((c) => c.label === label).length;
}

/** Skills as `name vN` for a stable comparison. */
export function skillList(config: EvalRunConfig): string[] {
  return config.skills.map((s) => `${s.name} v${s.version}`);
}

export function skillsDiffer(a: EvalRunConfig, b: EvalRunConfig): boolean {
  return skillList(a).join("\n") !== skillList(b).join("\n");
}
