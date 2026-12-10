import type { ConventionCandidateStatus, ConventionDropReason, ConventionScanStatus } from '@devdigest/shared';

/** The repo coordinates the conventions use case needs. */
export interface RepoCoordsView {
  id: string;
  owner: string;
  name: string;
}

/** The slice of the repo-intel index state exposed to the conventions use case. */
export interface IndexView {
  status: 'full' | 'partial' | 'degraded' | 'failed';
  degraded?: boolean;
  degradedReason?: string;
  reason?: string;
  /** Head SHA the index was last built for; empty before the first index. */
  lastIndexedSha?: string;
}

/** Count of dropped candidates per reason. */
export type DropCounts = Record<ConventionDropReason, number>;

/** Index status stored with a scan. */
export type ScanIndexStatus = 'full' | 'partial' | 'degraded' | 'failed';

/** How a scan ended, for the one log entry. */
export type ScanOutcome = 'done' | 'failed' | 'rejected_before_call';

/** Domain view of one stored candidate (the repository maps rows into it). */
export interface CandidateRecord {
  id: string;
  repoId: string;
  rule: string;
  category: string;
  evidencePath: string;
  evidenceStartLine: number | null;
  evidenceEndLine: number | null;
  evidenceSnippet: string;
  confidence: number;
  status: ConventionCandidateStatus;
  edited: boolean;
  skill: { id: string; name: string } | null;
}

/** A stored accepted/rejected candidate, as the scan needs it to avoid proposing it again. */
export interface KnownCandidate {
  rule: string;
  confidence: number | null;
  evidencePath: string | null;
  evidenceStartLine: number | null;
  evidenceEndLine: number | null;
}

/** Domain view of one `convention_scans` row. */
export interface ScanRecord {
  id: string;
  status: ConventionScanStatus;
  startedAt: Date;
  finishedAt: Date | null;
  sha: string | null;
  sampledFiles: number;
  skippedFiles: number;
  indexStatus: ScanIndexStatus | null;
  proposed: number;
  kept: number;
  dropped: DropCounts;
  error: string | null;
  provider: string | null;
  model: string | null;
  llmCalls: 0 | 1;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

/** A candidate that passed grounding: evidence is the real file text. */
export interface GroundedCandidate {
  rule: string;
  category: string;
  evidencePath: string;
  evidenceStartLine: number;
  evidenceEndLine: number;
  evidenceSnippet: string;
  confidence: number;
}

/** What a claim needs to open a `running` scan row. */
export interface ClaimScanInput {
  workspaceId: string;
  repoId: string;
  provider: string | null;
  model: string | null;
}

/** Result of the single-flight claim: our new running row, or the live one that blocks us. */
export type ScanClaim = { claimed: ScanRecord } | { running: ScanRecord };

/** Fields written when a scan ends (`done` or `failed`). */
export interface ScanFinish {
  status: 'done' | 'failed';
  finishedAt: Date;
  sha: string | null;
  sampledFiles: number;
  skippedFiles: number;
  indexStatus: ScanIndexStatus | null;
  proposed: number;
  kept: number;
  dropped: DropCounts;
  error: string | null;
  provider: string | null;
  model: string | null;
  llmCalls: 0 | 1;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

/** What a PATCH may change on a candidate. */
export interface CandidateChanges {
  status?: ConventionCandidateStatus;
  rule?: string;
  edited?: boolean;
}
