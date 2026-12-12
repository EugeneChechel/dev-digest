import { FORWARD_TIMEOUT_MS, MAX_DELIVERY_ATTEMPTS } from './constants.js';
import { backoffDelay } from './backoff.js';

export interface ForwardRequest {
  /** Where the team wants the notification delivered. */
  target_url: string;
  payload: unknown;
}

/**
 * Deliver a notification to the URL the caller asked for. Retries 5xx with backoff.
 */
export async function forwardNotification(req: ForwardRequest): Promise<number> {
  for (let attempt = 0; attempt < MAX_DELIVERY_ATTEMPTS; attempt++) {
    const res = await fetch(req.target_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req.payload),
      redirect: 'follow',
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
    if (res.status < 500) return res.status;
    await new Promise((r) => setTimeout(r, backoffDelay(attempt)));
  }
  return 502;
}
