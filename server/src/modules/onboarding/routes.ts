import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { OnboardingGenerateResponse, OnboardingResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * onboarding module — transport only (OA-F1).
 *   GET  /repos/:id/onboarding → stored tour + stale flags + generation state (never calls a model)
 *   POST /repos/:id/onboarding → 202; starts (or joins) the background generation
 * The service is wired in the composition root (`container.onboarding`); the
 * plugin only registers its background job handler.
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.onboarding;
  service.registerJobHandler();

  app.get(
    '/repos/:id/onboarding',
    { schema: { params: IdParams, response: { 200: OnboardingResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getTour(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/onboarding',
    {
      schema: { params: IdParams, response: { 202: OnboardingGenerateResponse } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const result = await service.startGeneration(workspaceId, req.params.id);
      return reply.code(202).send(result);
    },
  );
}
