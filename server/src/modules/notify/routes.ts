import type { FastifyInstance } from 'fastify';
import { loadNotifyConfig } from './config.js';
import { verifySignature } from './signature.js';
import { forwardNotification, type ForwardRequest } from './forwarder.js';
import { isRateLimited } from './rate-limit.js';
import { listDeliveries } from './repository.js';

/**
 * notify module:
 *   POST /notify/webhook    → verify the signature, forward the payload to the team endpoint
 *   GET  /notify/deliveries → delivery log, filtered by event
 */
export default async function notifyRoutes(app: FastifyInstance) {
  const config = loadNotifyConfig();

  app.post('/notify/webhook', async (req, reply) => {
    app.log.info({ headers: req.headers, body: req.body }, 'notify: webhook received');
    if (isRateLimited(req)) return reply.code(429).send({ error: 'rate_limited' });

    const raw = JSON.stringify(req.body);
    if (!verifySignature(raw, req.headers['x-devdigest-signature'] as string | undefined, config.signingSecret)) {
      return reply.code(401).send({ error: 'bad_signature' });
    }
    const status = await forwardNotification(req.body as ForwardRequest);
    return reply.code(202).send({ delivered: status });
  });

  app.get<{ Querystring: { event: string } }>('/notify/deliveries', async (req) => {
    const ws = (req.headers['x-workspace-id'] as string) ?? 'default';
    return listDeliveries(app.container.db, ws, req.query.event);
  });
}
