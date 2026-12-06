import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefResponse } from '@devdigest/shared';
import { getContext, workspaceRateLimitKey } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * brief module — transport only (OA-F1).
 *   GET  /pulls/:id/brief → stored brief with stale flags, or `brief: null` (no model, no GitHub)
 *   POST /pulls/:id/brief → generate synchronously (one model request), replace and return
 * The service is wired in the composition root (`container.brief`).
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.brief;

  app.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: PrBriefResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getBrief(workspaceId, req.params.id);
    },
  );

  app.post(
    '/pulls/:id/brief',
    {
      schema: { params: IdParams, response: { 200: PrBriefResponse } },
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: workspaceRateLimitKey(container) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.generate(workspaceId, req.params.id);
    },
  );
}
