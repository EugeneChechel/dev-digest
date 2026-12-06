import { z } from 'zod';
import { IntentRiskKind, Risk, ReviewFocusItem } from './brief.js';

/**
 * PR Why + Risk Brief (M5). One structured model call over seven inputs,
 * grounded against the PR diff and cached in `pr_brief.json` with the head SHA.
 */

export const BriefInputName = z.enum([
  'title',
  'description',
  'files',
  'intent',
  'blast',
  'linked_issue',
  'specs',
]);
export type BriefInputName = z.infer<typeof BriefInputName>;

export const BriefInputStatus = z.enum(['used', 'used_stale', 'truncated', 'missing']);
export type BriefInputStatus = z.infer<typeof BriefInputStatus>;

export const BriefMissingReason = z.enum([
  'empty',
  'not_derived',
  'flag_off',
  'index_failed',
  'no_data',
  'none_found',
  'github_unavailable',
  'not_available',
  'none_attached',
]);
export type BriefMissingReason = z.infer<typeof BriefMissingReason>;

export const BriefInputNote = z.enum(['index_partial', 'repo_too_large']);
export type BriefInputNote = z.infer<typeof BriefInputNote>;

export const BriefInput = z.object({
  name: BriefInputName,
  status: BriefInputStatus,
  reason: BriefMissingReason.nullable(),
  note: BriefInputNote.nullable(),
});
export type BriefInput = z.infer<typeof BriefInput>;

export const BriefRisk = Risk.extend({
  kind: IntentRiskKind,
  file_refs: z.array(z.string()).min(1),
});
export type BriefRisk = z.infer<typeof BriefRisk>;

export const BriefStaleReason = z.enum(['head_moved', 'generator_changed']);
export type BriefStaleReason = z.infer<typeof BriefStaleReason>;

export const BriefMetadata = z.object({
  head_sha: z.string(),
  generated_at: z.string(),
  generator_version: z.number().int(),
  provider: z.string(),
  model: z.string(),
  llm_calls: z.number().int().min(0).max(1),
  input_tokens: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  truncated: z.boolean(),
  dropped: z.object({ risks: z.number().int(), review_focus: z.number().int() }),
  stale: z.boolean(),
  stale_reasons: z.array(BriefStaleReason),
});
export type BriefMetadata = z.infer<typeof BriefMetadata>;

export const PrBriefRecord = z.object({
  summary: z.string(),
  risks: z.array(BriefRisk),
  review_focus: z.array(ReviewFocusItem),
  inputs: z.array(BriefInput),
  metadata: BriefMetadata,
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

export const PrBriefResponse = z.object({ brief: PrBriefRecord.nullable() });
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
