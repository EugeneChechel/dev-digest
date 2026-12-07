import type { Finding, Severity } from '@devdigest/shared';

/**
 * Multi-model consensus — merge the findings of several reviewer models into one
 * de-duplicated list. Two findings are "the same issue" when they cite the same
 * file, their line ranges overlap (± a tolerance), and either their titles are
 * similar or they share a category. Agreement between distinct models is a
 * trust signal (`agreed`); a finding raised by one model only is not.
 *
 * Pure and deterministic: no I/O, stable order for equal inputs.
 */

/** Max distance (lines) between two ranges still considered the same spot. */
export const CONSENSUS_LINE_TOLERANCE = 3;
/** Min Jaccard similarity of title tokens for two findings to match. */
export const CONSENSUS_TITLE_SIMILARITY = 0.4;

/** One model's findings (model id as given to the provider). */
export interface ModelFindings {
  model: string;
  findings: Finding[];
}

export interface MergeModelFindingsOptions {
  lineTolerance?: number;
  titleSimilarity?: number;
}

/** A merged finding: the strongest representative plus which models raised it. */
export type MergedFinding = Finding & {
  /** Distinct models that raised this issue, in input order. */
  models: string[];
  /** True when at least two distinct models raised it. */
  agreed: boolean;
};

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

const normalizePath = (p: string): string => p.trim().replace(/^\.\//, '').replace(/^[ab]\//, '');

function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 3),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function rangesNear(a: Finding, b: Finding, tolerance: number): boolean {
  const aEnd = Math.max(a.start_line, a.end_line);
  const bEnd = Math.max(b.start_line, b.end_line);
  return a.start_line <= bEnd + tolerance && b.start_line <= aEnd + tolerance;
}

interface Group {
  members: { model: string; finding: Finding; tokens: Set<string> }[];
}

function matches(
  group: Group,
  file: string,
  f: Finding,
  tokens: Set<string>,
  tolerance: number,
  similarity: number,
): boolean {
  return group.members.some(
    (m) =>
      normalizePath(m.finding.file) === file &&
      rangesNear(m.finding, f, tolerance) &&
      (jaccard(m.tokens, tokens) >= similarity || m.finding.category === f.category),
  );
}

export function mergeModelFindings(
  inputs: ModelFindings[],
  opts: MergeModelFindingsOptions = {},
): MergedFinding[] {
  const tolerance = opts.lineTolerance ?? CONSENSUS_LINE_TOLERANCE;
  const similarity = opts.titleSimilarity ?? CONSENSUS_TITLE_SIMILARITY;
  const groups: Group[] = [];

  for (const { model, findings } of inputs) {
    for (const finding of findings) {
      const file = normalizePath(finding.file);
      const tokens = titleTokens(finding.title);
      const group = groups.find((g) => matches(g, file, finding, tokens, tolerance, similarity));
      if (group) group.members.push({ model, finding, tokens });
      else groups.push({ members: [{ model, finding, tokens }] });
    }
  }

  const merged = groups.map((g): MergedFinding => {
    // Strongest representative: highest severity, then highest confidence, then first seen.
    let best = g.members[0]!.finding;
    for (const { finding } of g.members) {
      const d = SEVERITY_RANK[finding.severity] - SEVERITY_RANK[best.severity];
      if (d > 0 || (d === 0 && finding.confidence > best.confidence)) best = finding;
    }
    const models = [...new Set(g.members.map((m) => m.model))];
    return {
      ...best,
      file: normalizePath(best.file),
      confidence: Math.max(...g.members.map((m) => m.finding.confidence)),
      models,
      agreed: models.length >= 2,
    };
  });

  return merged.sort(
    (a, b) =>
      Number(b.agreed) - Number(a.agreed) ||
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      a.file.localeCompare(b.file) ||
      a.start_line - b.start_line,
  );
}
