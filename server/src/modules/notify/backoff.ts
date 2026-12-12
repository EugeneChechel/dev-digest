import { BASE_BACKOFF_MS } from './constants.js';

/**
 * Exponential backoff with full jitter, so retries from many deliveries
 * don't hit the receiver at the same moment.
 */
export function backoffDelay(attempt: number): number {
  const cap = BASE_BACKOFF_MS * 2 ** attempt;
  return Math.floor(Math.random() * cap);
}
