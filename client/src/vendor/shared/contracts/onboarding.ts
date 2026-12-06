import { z } from 'zod';
import { Provider } from './knowledge.js';

/**
 * Onboarding tour (M5). One tour per repo: five sections built deterministically
 * from repo-intel facts, plus optional model-written prose (at most one LLM call).
 * Reasons are structured so the client renders the text through i18n.
 */

export const OnboardingTourStatus = z.enum(['full', 'partial', 'skeleton']);
export type OnboardingTourStatus = z.infer<typeof OnboardingTourStatus>;

export const OnboardingReason = z.enum([
  'flag_off',
  'no_index',
  'index_failed',
  'unsupported_language',
  'no_api_key',
  'model_failed',
  'model_output_invalid',
  'index_partial',
  'index_bounded',
  'repo_facts_missing',
  'generation_timeout',
  'index_unreadable',
]);
export type OnboardingReason = z.infer<typeof OnboardingReason>;

export const OnboardingStaleReason = z.enum(['index_moved', 'generator_changed']);
export type OnboardingStaleReason = z.infer<typeof OnboardingStaleReason>;

export const OnboardingGenerationState = z.enum(['idle', 'generating', 'failed']);
export type OnboardingGenerationState = z.infer<typeof OnboardingGenerationState>;

export const OnboardingPackageManager = z.enum(['pnpm', 'npm', 'yarn', 'bun', 'none']);
export type OnboardingPackageManager = z.infer<typeof OnboardingPackageManager>;

export const OnboardingRankSignal = z.enum(['import_graph', 'import_graph_and_hotness']);
export type OnboardingRankSignal = z.infer<typeof OnboardingRankSignal>;

export const OnboardingCriticalPathKind = z.enum(['endpoint', 'cron', 'entry_point']);
export type OnboardingCriticalPathKind = z.infer<typeof OnboardingCriticalPathKind>;

export const OnboardingRunStepKind = z.enum(['install', 'environment', 'services', 'run']);
export type OnboardingRunStepKind = z.infer<typeof OnboardingRunStepKind>;

export const OnboardingDifficulty = z.enum(['Low', 'Medium', 'High']);
export type OnboardingDifficulty = z.infer<typeof OnboardingDifficulty>;

export const OnboardingCriticalReason = z.object({
  endpoints: z.number().int(),
  crons: z.number().int(),
  imports: z.number().int(),
  imported_by: z.number().int(),
});
export type OnboardingCriticalReason = z.infer<typeof OnboardingCriticalReason>;

export const OnboardingReadingReason = z.object({
  rank_position: z.number().int().min(1),
  imported_by: z.number().int(),
});
export type OnboardingReadingReason = z.infer<typeof OnboardingReadingReason>;

export const OnboardingArchitecture = z.object({
  narrative: z.string().nullable(),
  facts: z.object({
    languages: z.array(z.object({ language: z.string(), files: z.number().int() })),
    package_manager: OnboardingPackageManager.nullable(),
    top_level_dirs: z.array(z.string()),
    entry_points: z.array(z.string()),
  }),
  diagram: z.string(),
  components: z.array(z.object({ name: z.string(), kind: z.enum(['directory', 'service']) })),
  connections: z.array(z.object({ from: z.string(), to: z.string() })),
});
export type OnboardingArchitecture = z.infer<typeof OnboardingArchitecture>;

export const OnboardingCriticalPath = z.object({
  path: z.string(),
  kind: OnboardingCriticalPathKind,
  reason: OnboardingCriticalReason,
  note: z.string().nullable(),
});
export type OnboardingCriticalPath = z.infer<typeof OnboardingCriticalPath>;

export const OnboardingRunStep = z.object({
  step: OnboardingRunStepKind,
  command: z.string(),
  source: z.string(),
});
export type OnboardingRunStep = z.infer<typeof OnboardingRunStep>;

export const OnboardingReadingItem = z.object({
  position: z.number().int().min(1),
  path: z.string(),
  reason: OnboardingReadingReason,
  why: z.string().nullable(),
});
export type OnboardingReadingItem = z.infer<typeof OnboardingReadingItem>;

export const OnboardingFirstTask = z.object({
  title: z.string(),
  scope: z.string(),
  difficulty: OnboardingDifficulty,
  description: z.string(),
});
export type OnboardingFirstTask = z.infer<typeof OnboardingFirstTask>;

export const OnboardingMetadata = z.object({
  status: OnboardingTourStatus,
  reasons: z.array(OnboardingReason),
  generated_at: z.string(),
  indexed_sha: z.string(),
  generator_version: z.number().int(),
  files_indexed: z.number().int(),
  files_total: z.number().int(),
  rank_signal: OnboardingRankSignal,
  truncated: z.boolean(),
  provider: Provider,
  model: z.string(),
  llm_calls: z.union([z.literal(0), z.literal(1)]),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type OnboardingMetadata = z.infer<typeof OnboardingMetadata>;

/** Key order is fixed: it is the section order on the page. */
export const Onboarding = z.object({
  architecture_overview: OnboardingArchitecture,
  critical_paths: z.array(OnboardingCriticalPath),
  how_to_run: z.array(OnboardingRunStep),
  guided_reading: z.array(OnboardingReadingItem),
  first_tasks: z.array(OnboardingFirstTask),
  metadata: OnboardingMetadata,
});
export type Onboarding = z.infer<typeof Onboarding>;

export const OnboardingGeneration = z.object({
  state: OnboardingGenerationState,
  started_at: z.string().nullable(),
  reasons: z.array(OnboardingReason),
});
export type OnboardingGeneration = z.infer<typeof OnboardingGeneration>;

export const OnboardingResponse = z.object({
  tour: Onboarding.nullable(),
  stale: z.boolean(),
  stale_reasons: z.array(OnboardingStaleReason),
  index_sha: z.string().nullable(),
  generation: OnboardingGeneration,
});
export type OnboardingResponse = z.infer<typeof OnboardingResponse>;

export const OnboardingGenerateResponse = z.object({
  generation: OnboardingGeneration,
});
export type OnboardingGenerateResponse = z.infer<typeof OnboardingGenerateResponse>;
