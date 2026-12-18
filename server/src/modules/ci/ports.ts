import type { TxHandle } from '../../platform/unit-of-work.js';
import type {
  CiAgentBundle,
  CiInstallationRecord,
  CiRepo,
  CiRunInsert,
  CiSearchRow,
} from './types.js';
import type { CiRun } from '@devdigest/shared';

/**
 * Persistence port for the ci use cases. `CiRepository` implements it;
 * hermetic service tests pass an in-memory fake.
 */
export interface CiStore {
  findRepo(workspaceId: string, fullName: string): Promise<CiRepo | undefined>;
  /** Installations of the workspace's agents, with the status of each one's latest CI run. */
  listInstallations(
    workspaceId: string,
    filter: { agentId?: string; repo?: string },
  ): Promise<CiInstallationRecord[]>;
  /**
   * Upsert the installation of (agent, repo) and set `workflowVersion` on every
   * installation of that repo (the workflow file is shared). Returns the agent's row.
   */
  saveInstallation(
    workspaceId: string,
    input: { agentId: string; repo: string; slug: string; workflowVersion: number },
    tx?: TxHandle,
  ): Promise<CiInstallationRecord>;
  /** `<github run id>:<attempt>` of every Actions run already imported for the repo. */
  importedRunKeys(workspaceId: string, repo: string): Promise<Set<string>>;
  /** Store one CI run. false = it was already stored (nothing changed). */
  insertCiRun(workspaceId: string, run: CiRunInsert, tx?: TxHandle): Promise<boolean>;
  listRuns(workspaceId: string, agentId: string | undefined, limit: number): Promise<CiRun[]>;
  /** Free-text search over CI runs by repo or agent slug. */
  searchRuns(query: string, sort: string): Promise<CiSearchRow[]>;
  /** Remove one installation; its CI runs keep their rows. */
  deleteInstallation(installationId: string): Promise<void>;
}

/** The agent module's data the export needs, behind the composition root (OA-B1). */
export interface CiAgentSource {
  /** Agent of the workspace with its linked skills in link order; undefined when not found. */
  getAgent(workspaceId: string, agentId: string): Promise<CiAgentBundle | undefined>;
}
