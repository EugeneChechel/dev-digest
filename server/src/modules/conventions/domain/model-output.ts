import { z } from 'zod';
import { isStructuredOutputError } from '@devdigest/reviewer-core';
import {
  MODEL_OUTPUT_MAX_CANDIDATES,
  OUTPUT_CATEGORY_MAX,
  OUTPUT_PATH_MAX,
  OUTPUT_RULE_MAX,
  OUTPUT_SNIPPET_MAX,
} from '../constants.js';

/**
 * What the model returns. No optional fields (strict json_schema, like the brief output):
 * an empty `category` means "none". Limits are checked after parsing by `validateModelOutput`.
 */
export const ConventionModelOutput = z.object({
  candidates: z.array(
    z.object({
      rule: z.string(),
      category: z.string(),
      evidence_path: z.string(),
      evidence_snippet: z.string(),
      confidence: z.number(),
    }),
  ),
});
export type ConventionModelOutput = z.infer<typeof ConventionModelOutput>;

/** A breach of a count, length or range limit makes the whole output invalid. */
export function validateModelOutput(out: ConventionModelOutput): { ok: boolean } {
  const c = out.candidates;
  const bad =
    c.length > MODEL_OUTPUT_MAX_CANDIDATES ||
    c.some(
      (x) =>
        x.rule.length < 1 ||
        x.rule.length > OUTPUT_RULE_MAX ||
        x.category.length > OUTPUT_CATEGORY_MAX ||
        x.evidence_path.length > OUTPUT_PATH_MAX ||
        x.evidence_snippet.length > OUTPUT_SNIPPET_MAX ||
        !Number.isFinite(x.confidence) ||
        x.confidence < 0 ||
        x.confidence > 1,
    );
  return { ok: !bad };
}

/** A shape or schema failure is `conventions_model_output_invalid`; any other error is `conventions_model_failed`. */
export function classifyModelError(err: unknown): 'conventions_model_failed' | 'conventions_model_output_invalid' {
  return isStructuredOutputError(err) ? 'conventions_model_output_invalid' : 'conventions_model_failed';
}
