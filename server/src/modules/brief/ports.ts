import type {
  BlastRadiusResponse,
  GitHubClient,
  PrDetail,
  PrBriefRecord,
  PrIntentRecord,
  RepoRef,
} from '@devdigest/shared';

/**
 * Persistence port of the stored brief. `BriefRepository` implements it;
 * hermetic service tests pass an in-memory fake. One row per PR.
 */
export interface BriefStore {
  /** The raw stored JSON, or undefined. Parsed by the domain (a bad record is `null`, AC-58). */
  find(prId: string): Promise<unknown | undefined>;
  /** Upsert the brief. `false` when the PR no longer exists (FK violation). */
  save(prId: string, record: PrBriefRecord): Promise<boolean>;
}

/** Read-only view of a persisted PR (the pulls module's facade). Never calls GitHub. */
export interface PrSnapshotReader {
  persistedDetail(
    workspaceId: string,
    prId: string,
  ): Promise<{ detail: PrDetail; repo: RepoRef & { id: string } }>;
}

/** The stored intent of a PR (the intent module's facade). */
export interface IntentReader {
  getForPull(workspaceId: string, prId: string): Promise<{ intent: PrIntentRecord | null }>;
}

/** The blast radius of a PR (the blast module's facade). */
export interface BlastReader {
  forPull(workspaceId: string, prId: string): Promise<BlastRadiusResponse>;
}

/** The two GitHub calls the linked issue needs. */
export type IssueSource = Pick<GitHubClient, 'getIssue' | 'listClosingIssueNumbers'>;

/** Context documents attached to the repo's agents (SPEC-13; not implemented yet → container passes `null`). */
export interface ContextDocsReader {
  attachedDocs(workspaceId: string, repoId: string): Promise<{ path: string; text: string }[]>;
}
