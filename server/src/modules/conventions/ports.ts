import type { ConventionCandidateStatus, RepoRef, Skill, SkillType } from '@devdigest/shared';
import type { TxHandle } from '../../platform/unit-of-work.js';
import type {
  CandidateChanges,
  CandidateRecord,
  ClaimScanInput,
  GroundedCandidate,
  IndexView,
  KnownCandidate,
  RepoCoordsView,
  ScanClaim,
  ScanFinish,
  ScanRecord,
} from './types.js';

/** Repo lookup (the pulls facade). Throws `NotFoundError` outside the workspace. */
export interface RepoLookup {
  repoCoords(workspaceId: string, repoId: string): Promise<RepoCoordsView>;
}

/** Read side of the repo-intel facade. */
export interface ConventionIndexReader {
  getIndexState(repoId: string): Promise<IndexView>;
  getConventionSamples(repoId: string, n: number): Promise<string[]>;
}

/** Clone file access (the `GitClient` port, structurally). */
export interface ConventionFileSource {
  listFiles(repo: RepoRef, patterns: string[]): Promise<{ path: string; bytes: number }[]>;
  readFile(repo: RepoRef, path: string): Promise<string>;
}

/** Clone access for a scan: the file source plus the HEAD SHA (the `GitClient` port, structurally). */
export interface CloneReader extends ConventionFileSource {
  currentHead(repo: RepoRef): Promise<string>;
}

/** Facade of the skills module: creates the skill inside the caller's transaction (OA-B1, OA-A3). */
export interface SkillWriter {
  createExtracted(
    workspaceId: string,
    input: {
      name: string;
      description: string;
      type: SkillType;
      body: string;
      enabled: boolean;
      evidenceFiles: string[];
    },
    tx: TxHandle,
  ): Promise<Skill>;
}

/** Persistence of convention candidates and scans (owned by this module). */
export interface ConventionsStore {
  /** Candidates of a repo with the skill they are in; confidence desc (nulls last), rule asc. */
  listCandidates(repoId: string): Promise<CandidateRecord[]>;
  findCandidate(repoId: string, id: string): Promise<CandidateRecord | undefined>;
  updateCandidate(repoId: string, id: string, changes: CandidateChanges): Promise<CandidateRecord | undefined>;
  /** Moves every candidate in `from` to `to`; `onlyWithoutSkill` skips candidates that are in a skill. */
  bulkSetStatus(
    repoId: string,
    from: ConventionCandidateStatus,
    to: ConventionCandidateStatus,
    opts?: { onlyWithoutSkill?: boolean },
  ): Promise<void>;
  /** Accepted and rejected candidates (a re-scan must not propose them again). */
  /** With `tx`, first locks every candidate row of the repo so a parallel decision waits for the write. */
  knownRules(repoId: string, tx?: TxHandle): Promise<KnownCandidate[]>;
  /** Only the listed ids that are `accepted` candidates of the repo. */
  findAccepted(repoId: string, ids: string[], tx?: TxHandle): Promise<CandidateRecord[]>;
  setSkill(repoId: string, ids: string[], skillId: string, tx?: TxHandle): Promise<void>;
  latestScan(repoId: string): Promise<ScanRecord | undefined>;
  /** SHA of the latest `done` scan. */
  lastDoneSha(repoId: string): Promise<string | null>;
  /** Single-flight: marks running scans older than `staleBefore` as interrupted, then opens a running row unless a live one exists. */
  claimScan(input: ClaimScanInput, now: Date, staleBefore: Date, tx?: TxHandle): Promise<ScanClaim>;
  /** Ends the scan and replaces the pending candidates, only while the scan is still `running`; false = lost the claim. */
  completeScan(scanId: string, fields: ScanFinish, kept: GroundedCandidate[], tx?: TxHandle): Promise<boolean>;
  /** Ends the scan as failed, only while it is still `running`. */
  failScan(scanId: string, fields: ScanFinish): Promise<boolean>;
}
