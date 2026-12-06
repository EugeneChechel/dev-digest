import type { ClaimResult, FinishInput, GenerationPayload, IndexSnapshotView, RepoCoordsView, StoredOnboardingRow } from './types.js';

/**
 * Persistence port of the tour row. `OnboardingRepository` implements it; hermetic
 * service tests pass an in-memory fake. `claim` and `finish` are single conditional
 * statements (no transaction needed, OA-A3).
 */
export interface OnboardingStore {
  find(repoId: string): Promise<StoredOnboardingRow | undefined>;
  /** Atomically take the generation slot unless a live generation owns it. */
  claim(repoId: string, generationId: string, now: Date, staleBefore: Date): Promise<ClaimResult>;
  /**
   * Apply a result only while `generationId` still owns the row and started at or
   * after `notBefore`. Returns false when the result was not applied.
   */
  finish(repoId: string, generationId: string, notBefore: Date, input: FinishInput): Promise<boolean>;
}

/** Repo lookup (the pulls facade). Throws `NotFoundError` outside the workspace. */
export interface RepoLookup {
  repoCoords(workspaceId: string, repoId: string): Promise<RepoCoordsView>;
}

/** Read side of the repo-intel facade. */
export interface TourIndexReader {
  getTourSnapshot(repoId: string): Promise<IndexSnapshotView>;
  getIndexState(repoId: string): Promise<{ lastIndexedSha: string }>;
}

/** Background job queue (JobRunner, structurally). */
export interface JobQueue {
  register(kind: string, handler: (payload: unknown) => Promise<void>): void;
  enqueue(workspaceId: string, kind: string, payload: GenerationPayload): Promise<unknown>;
}
