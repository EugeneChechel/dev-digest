import { Onboarding } from '@devdigest/shared';
import {
  FINISH_RESERVE_MS,
  GENERATION_TIMEOUT_MS,
  MIN_MODEL_WINDOW_MS,
  MODEL_TIMEOUT_MS,
} from './constants.js';

/**
 * onboarding — pure domain functions (OA-D1). No I/O, no framework, no ORM; time
 * and ids arrive as parameters. Unit-test these without mocks.
 */

/** A stored tour that no longer parses against the current contract reads as absent (AC-27). */
export function parseStoredTour(json: unknown): Onboarding | null {
  if (json === null || json === undefined) return null;
  const parsed = Onboarding.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** An index state with no SHA (never indexed) has no current SHA. */
export function currentIndexSha(lastIndexedSha: string | undefined): string | null {
  return lastIndexedSha ? lastIndexedSha : null;
}

/**
 * The timeout of the one model request: 60 s at most, and never past the 120 s
 * generation deadline minus a reserve for persisting. Returns null when the
 * remaining window is too small to start the call.
 */
export function effectiveModelTimeout(startedAtMs: number, nowMs: number): number | null {
  const remaining = startedAtMs + GENERATION_TIMEOUT_MS - nowMs - FINISH_RESERVE_MS;
  const timeout = Math.min(MODEL_TIMEOUT_MS, remaining);
  return timeout < MIN_MODEL_WINDOW_MS ? null : timeout;
}
