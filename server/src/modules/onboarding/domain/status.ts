import type {
  Onboarding,
  OnboardingGeneration,
  OnboardingReason,
  OnboardingStaleReason,
  OnboardingTourStatus,
} from '@devdigest/shared';
import { GENERATION_TIMEOUT_MS } from '../constants.js';
import type { IndexSnapshotView, RepoFactsView, StoredOnboardingRow } from '../types.js';

/** Reference table "Status and reasons" and the generation lifecycle. Pure (OA-D1). */

export interface Gate {
  /** A reason that makes the tour a skeleton before any model call. */
  skeletonReason: OnboardingReason | null;
  /** `partial` reasons in table order; empty when the gate already skeletons. */
  partialReasons: OnboardingReason[];
}

/** A-11: facts exist when any manifest-derived fact is present (languages do not count). */
export function factsExist(facts: RepoFactsView | null): boolean {
  if (!facts) return false;
  return (
    facts.packageManager !== 'none' ||
    facts.scripts.length > 0 ||
    facts.composeServices.length > 0 ||
    facts.envKeys.length > 0 ||
    facts.makeTargets.length > 0 ||
    (facts.readmeExcerpt?.length ?? 0) > 0
  );
}

/** A-10: counts from the recorded facts, else from the index state. */
export function sourceCounts(snapshot: IndexSnapshotView): { indexed: number; total: number } {
  if (snapshot.repoFacts) return { ...snapshot.repoFacts.sourceFiles };
  const n = snapshot.state?.filesIndexed ?? 0;
  return { indexed: n, total: n };
}

/** First matching row decides the skeleton; `partial` reasons add up (A-9). `no_api_key` is the caller's. */
export function gateBeforeCall(snapshot: IndexSnapshotView): Gate {
  const skeleton = (reason: OnboardingReason): Gate => ({ skeletonReason: reason, partialReasons: [] });
  if (!snapshot.enabled) return skeleton('flag_off');
  const state = snapshot.state;
  if (!state) return skeleton('no_index');
  if (state.status === 'failed' || state.status === 'degraded') return skeleton('index_failed');
  const { indexed, total } = sourceCounts(snapshot);
  const hasFacts = factsExist(snapshot.repoFacts);
  if (indexed === 0 && !hasFacts) return skeleton('unsupported_language');

  const partial: OnboardingReason[] = [];
  if (state.status === 'partial' && state.reason !== 'no_files') partial.push('index_partial');
  if (indexed < total) partial.push('index_bounded');
  if (indexed === 0 && hasFacts) partial.push('unsupported_language');
  if (snapshot.repoFacts === null) partial.push('repo_facts_missing');
  return { skeletonReason: null, partialReasons: partial };
}

export interface FinalStatus {
  status: OnboardingTourStatus;
  reasons: OnboardingReason[];
}

/** `skeletonReason`: the gate's, `no_api_key`, `model_failed` or `model_output_invalid`. */
export function finalizeStatus(skeletonReason: OnboardingReason | null, partialReasons: OnboardingReason[]): FinalStatus {
  if (skeletonReason) return { status: 'skeleton', reasons: [skeletonReason, ...partialReasons] };
  if (partialReasons.length > 0) return { status: 'partial', reasons: partialReasons };
  return { status: 'full', reasons: [] };
}

/** A skeleton never replaces a stored full or partial tour (AC-19, AC-20). */
export function decideOutcome(
  newStatus: OnboardingTourStatus,
  storedStatus: OnboardingTourStatus | null,
): 'store' | 'keep' {
  if (newStatus !== 'skeleton') return 'store';
  return storedStatus === 'full' || storedStatus === 'partial' ? 'keep' : 'store';
}

/**
 * The generator version to stamp on a tour. Facts recorded before `envFile` existed (key absent,
 * not null) make how-to-run fall back to `.env.example`; a tour built from them carries the
 * previous version, so it stays `generator_changed`-stale until the facts are rebuilt (Refresh)
 * and the tour is regenerated.
 */
export function stampedGeneratorVersion(facts: { envFile?: string | null } | null, current: number): number {
  return facts !== null && facts.envFile === undefined ? current - 1 : current;
}

/** Stale by the index SHA and the generator version only; never by the model (AC-26). */
export function staleReasons(
  tour: Onboarding | null,
  currentSha: string | null,
  generatorVersion: number,
): OnboardingStaleReason[] {
  if (!tour) return [];
  const reasons: OnboardingStaleReason[] = [];
  if (currentSha !== null && tour.metadata.indexed_sha !== currentSha) reasons.push('index_moved');
  if (tour.metadata.generator_version !== generatorVersion) reasons.push('generator_changed');
  return reasons;
}

/** The instant the 120 s deadline counts from: the job start, or the claim until the job starts. */
function deadlineBase(row: StoredOnboardingRow): Date | null {
  return row.generationJobStartedAt ?? row.generationStartedAt;
}

/** True when `row` is the live generation `generationId` at time `nowMs`. */
export function ownsClaim(row: StoredOnboardingRow | undefined | null, generationId: string, nowMs: number): boolean {
  if (!row || row.generationState !== 'generating' || row.generationId !== generationId) return false;
  const base = deadlineBase(row);
  if (!base) return false;
  return nowMs - base.getTime() < GENERATION_TIMEOUT_MS;
}

/** The generation state as served by GET. A generating row older than 120 s reads as failed (AC-22). */
export function generationView(row: StoredOnboardingRow | undefined | null, nowMs: number): OnboardingGeneration {
  if (!row || row.generationState === 'idle') return { state: 'idle', started_at: null, reasons: [] };
  const startedAt = row.generationStartedAt ? row.generationStartedAt.toISOString() : null;
  if (row.generationState === 'generating') {
    const base = deadlineBase(row);
    const expired = !base || nowMs - base.getTime() >= GENERATION_TIMEOUT_MS;
    return expired
      ? { state: 'failed', started_at: startedAt, reasons: ['generation_timeout'] }
      : { state: 'generating', started_at: startedAt, reasons: [] };
  }
  return { state: 'failed', started_at: startedAt, reasons: row.generationReasons };
}
