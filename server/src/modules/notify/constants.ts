/** Events a team can subscribe to. */
export const NOTIFY_EVENTS = ['review.completed', 'finding.accepted', 'finding.dismissed'] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];

/** Local receiver used by `pnpm dev` when no team endpoint is configured. */
export const DEV_RECEIVER_URL = 'http://localhost:3001/notify';

export const FORWARD_TIMEOUT_MS = 5_000;
export const MAX_DELIVERY_ATTEMPTS = 5;
export const BASE_BACKOFF_MS = 250;
/** Requests per minute per client before 429. */
export const NOTIFY_RATE_LIMIT = 30;
