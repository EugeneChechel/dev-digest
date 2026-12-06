import { z } from 'zod';
import { RiskSeverity } from '@devdigest/shared';
import { isStructuredOutputError } from '@devdigest/reviewer-core';
import {
  FOCUS_REASON_MAX,
  RISK_EXPLANATION_MAX,
  MAX_FOCUS,
  MAX_RISKS,
  RISK_TITLE_MAX,
  SUMMARY_MAX,
} from '../constants.js';

/**
 * What the model returns. No optional fields (strict json_schema, like the tour output);
 * lengths are checked after parsing by `validateModelOutput`, counts and paths by grounding.
 */
export const BriefModelOutput = z.object({
  summary: z.string(),
  risks: z.array(
    z.object({
      kind: z.string(),
      title: z.string(),
      explanation: z.string(),
      severity: RiskSeverity,
      file_refs: z.array(z.string()),
    }),
  ),
  review_focus: z.array(z.object({ file: z.string(), line: z.number().int(), reason: z.string() })),
});
export type BriefModelOutput = z.infer<typeof BriefModelOutput>;

/**
 * A breach of a length limit or `line < 1` makes the whole output invalid. A count over the cap is not a breach (AC-35),
 * and items beyond the cap are not checked: grounding drops them (A-13).
 */
export function validateModelOutput(out: BriefModelOutput): { ok: boolean } {
  const bad =
    out.summary.length > SUMMARY_MAX ||
    out.risks.slice(0, MAX_RISKS).some((r) => r.title.length > RISK_TITLE_MAX || r.explanation.length > RISK_EXPLANATION_MAX) ||
    out.review_focus.slice(0, MAX_FOCUS).some((f) => f.line < 1 || f.reason.length > FOCUS_REASON_MAX);
  return { ok: !bad };
}

/** A shape or schema failure is `brief_model_output_invalid`; any other error is `brief_model_failed`. */
export function classifyModelError(err: unknown): 'brief_model_failed' | 'brief_model_output_invalid' {
  return isStructuredOutputError(err) ? 'brief_model_output_invalid' : 'brief_model_failed';
}
