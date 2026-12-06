/**
 * onboarding — domain types. Structural views of the repo-intel facade: this
 * module never imports repo-intel files (OA-B1), the container wires the facade.
 */
import type { OnboardingGenerationState, OnboardingReason } from '@devdigest/shared';

/** The repo coordinates the use cases need. */
export interface RepoCoordsView {
  id: string;
  owner: string;
  name: string;
}

export type IndexStatusView = 'full' | 'partial' | 'degraded' | 'failed';

/** The slice of the persisted index state the tour reads. */
export interface IndexStateView {
  status: IndexStatusView;
  /** Index reason; `no_files` marks a repo without supported source files. */
  reason?: string;
  filesIndexed: number;
  lastIndexedSha: string;
}

/** Repo-level facts recorded by the indexer. */
export interface RepoFactsView {
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun' | 'none';
  lockfile: string | null;
  scripts: { name: string; command: string }[];
  composeFile: string | null;
  composeServices: string[];
  envKeys: string[];
  /** Env template name; absent in older rows (readers fall back to `.env.example`). */
  envFile?: string | null;
  makeTargets: string[];
  languages: { language: string; files: number }[];
  readmeExcerpt: string | null;
  sourceFiles: { indexed: number; total: number };
}

export interface RankedFileView {
  path: string;
  rank: number;
  hotness: number;
  importedBy: number;
  imports: number;
}

/** Everything the generator reads from repo-intel, in one consistent snapshot. */
export interface IndexSnapshotView {
  enabled: boolean;
  state: IndexStateView | null;
  repoFacts: RepoFactsView | null;
  files: RankedFileView[];
  edges: { from: string; to: string }[];
  fileFacts: { path: string; endpoints: string[]; crons: string[] }[];
  repoMap: string;
}

/** The stored `onboarding` row as the domain sees it. */
export interface StoredOnboardingRow {
  repoId: string;
  /** Raw stored tour; validated against the current contract on read. */
  json: unknown;
  generationState: OnboardingGenerationState;
  generationId: string | null;
  /** Claim time (POST); served to the client as `started_at`, never changes until finish. */
  generationStartedAt: Date | null;
  /** Job start; the deadline counts from here, or from `generationStartedAt` until the job starts. */
  generationJobStartedAt: Date | null;
  generationReasons: OnboardingReason[];
}

export interface ClaimResult {
  claimed: boolean;
  /** The row after the attempt (the in-progress generation when not claimed). */
  current: StoredOnboardingRow | null;
}

export interface FinishInput {
  /** Present only when the generation's tour replaces the stored one. */
  tourJson?: unknown;
  state: Exclude<OnboardingGenerationState, 'generating'>;
  reasons: OnboardingReason[];
}

/** Payload of the background job. */
export interface GenerationPayload {
  workspaceId: string;
  repoId: string;
  generationId: string;
}

/**
 * Log-only outcome. `failed` = the generation ended as `failed` with a reason and no tour
 * (`generation_timeout` before the call, `index_failed` on an unreadable index); the contract's
 * outcomes do not include it.
 */
export type GenerationOutcome = 'stored' | 'kept_previous' | 'discarded' | 'failed';

/** Logging port (Fastify's pino satisfies it). */
export interface OnboardingLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}
