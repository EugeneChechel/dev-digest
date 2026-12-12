import type { FastifyRequest } from 'fastify';
import { NOTIFY_RATE_LIMIT } from './constants.js';

const hits = new Map<string, { count: number; windowStart: number }>();

/** Client key: the original caller IP when we sit behind the dev proxy. */
export function clientKey(req: FastifyRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  return (Array.isArray(forwarded) ? forwarded[0] : forwarded) ?? req.ip;
}

/** true when the caller is over the per-minute cap. */
export function isRateLimited(req: FastifyRequest, now = Date.now()): boolean {
  const key = clientKey(req);
  const entry = hits.get(key);
  if (!entry || now - entry.windowStart > 60_000) {
    hits.set(key, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > NOTIFY_RATE_LIMIT;
}
