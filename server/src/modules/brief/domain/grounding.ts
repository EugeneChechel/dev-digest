import { IntentRiskKind, type BriefRisk, type ReviewFocusItem } from '@devdigest/shared';
import { MAX_FOCUS, MAX_RISKS } from '../constants.js';
import type { LineRange } from '../types.js';
import type { BriefModelOutput } from './model-output.js';

/** Model output is untrusted: paths and lines are checked against the PR before anything is stored. Pure. */

/** Repo-relative path: no leading `./` or `/`, no trailing `:N` / `:N-M`. */
export function normalizePath(p: string): string {
  return p
    .trim()
    .replace(/:\d+(?:-\d+)?$/, '')
    .replace(/^(?:\.\/|\/)+/, '');
}

export interface GroundingInput {
  /** Paths a risk may name. */
  allowedRiskPaths: ReadonlySet<string>;
  /** PR file → new-side ranges (`null` = no patch). Only these files may carry a focus item. */
  focusRanges: ReadonlyMap<string, readonly LineRange[] | null>;
}

export interface GroundedBrief {
  risks: BriefRisk[];
  review_focus: ReviewFocusItem[];
  dropped: { risks: number; review_focus: number };
}

/**
 * Cut to 6 risks / 8 focus items in the model's order first (the rest counts as dropped, A-13),
 * then keep only grounded items. Order of the model is kept.
 */
export function groundBrief(out: BriefModelOutput, input: GroundingInput): GroundedBrief {
  const risksIn = out.risks.slice(0, MAX_RISKS);
  const focusIn = out.review_focus.slice(0, MAX_FOCUS);

  const risks: BriefRisk[] = [];
  for (const r of risksIn) {
    const refs = [
      ...new Set(
        r.file_refs.map(normalizePath).filter((p) => input.allowedRiskPaths.has(p)),
      ),
    ];
    if (refs.length === 0) continue;
    const kind = IntentRiskKind.safeParse(r.kind);
    risks.push({
      kind: kind.success ? kind.data : 'other',
      title: r.title,
      explanation: r.explanation,
      severity: r.severity,
      file_refs: refs,
    });
  }

  const focus: ReviewFocusItem[] = [];
  for (const f of focusIn) {
    const file = normalizePath(f.file);
    const ranges = input.focusRanges.get(file);
    if (!ranges) continue;
    if (!ranges.some((r) => f.line >= r.start && f.line <= r.end)) continue;
    focus.push({ file, line: f.line, reason: f.reason });
  }

  return {
    risks,
    review_focus: focus,
    dropped: {
      risks: out.risks.length - risks.length,
      review_focus: out.review_focus.length - focus.length,
    },
  };
}
