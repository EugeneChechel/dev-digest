import type { EvalSkillSnapshot } from '@devdigest/shared';

/** Stale helper (pure). */

export interface CurrentEvalState {
  agentVersion: number;
  datasetVersion: number;
  /** Enabled linked skills as they are now. */
  skills: { id: string; version: number }[];
}

export interface LastDoneRun {
  agent_version: number;
  dataset_version: number;
  skills: Pick<EvalSkillSnapshot, 'id' | 'version'>[];
}

function skillKey(s: { id: string; version: number }): string {
  return `${s.id}@${s.version}`;
}

/**
 * An agent is stale when its agent version, dataset version or the versions of
 * its enabled linked skills differ from its newest `done` run (AC-57). Without
 * a `done` run there is nothing to be stale against.
 */
export function isStale(current: CurrentEvalState, last: LastDoneRun | null): boolean {
  if (!last) return false;
  if (current.agentVersion !== last.agent_version) return true;
  if (current.datasetVersion !== last.dataset_version) return true;
  const a = current.skills.map(skillKey).sort();
  const b = last.skills.map(skillKey).sort();
  return a.length !== b.length || a.some((k, i) => k !== b[i]);
}
