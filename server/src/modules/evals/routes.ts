import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseManualInput,
  EvalCaseUpdate,
  EvalCasesResponse,
  EvalCompare,
  EvalCompareQuery,
  EvalDashboard,
  EvalDraftQuery,
  EvalRunDetail,
  EvalRunSummary,
} from '@devdigest/shared';
import { getContext, workspaceRateLimitKey } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EVAL_RUN_RATE_MAX } from './constants.js';

/**
 * evals module — transport only (OA-F1).
 *   GET    /findings/:id/eval-case-draft → draft of a case from an accepted / dismissed finding (stores nothing)
 *   POST   /agents/:id/eval-cases        → save a case (diff frozen server-side)
 *   POST   /agents/:id/eval-cases/manual → Case Editor: save a hand-written case from a pasted diff
 *   GET    /agents/:id/eval-cases        → dataset version + cases with their latest status
 *   GET|PUT|DELETE /eval-cases/:id       → one case
 *   POST   /agents/:id/eval-runs         → snapshot cases + config, queue a run (202)
 *   GET    /agents/:id/eval-runs         → run history (50 newest)
 *   GET    /eval-runs/compare            → two done runs of one agent
 *   GET    /eval-runs/:id                → run detail with per-case results
 *   GET    /eval/dashboard               → one row per agent with evals + 20 recent runs
 * The service is wired in the composition root (`container.evals`). No route calls a model.
 */
export default async function evalsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.evals;

  app.get(
    '/findings/:id/eval-case-draft',
    { schema: { params: IdParams, querystring: EvalDraftQuery, response: { 200: EvalCaseDraft } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.draft(workspaceId, req.params.id, req.query.scope);
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalCaseInput, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createCase(workspaceId, req.params.id, req.body);
      return reply.code(201).send(created);
    },
  );

  app.post(
    '/agents/:id/eval-cases/manual',
    { schema: { params: IdParams, body: EvalCaseManualInput, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createManualCase(workspaceId, req.params.id, req.body);
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCasesResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listCases(workspaceId, req.params.id);
    },
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getCase(workspaceId, req.params.id);
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseUpdate, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/eval-cases/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(container, req);
    await service.deleteCase(workspaceId, req.params.id);
    return reply.code(204).send();
  });

  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, response: { 202: EvalRunSummary } },
      config: {
        rateLimit: {
          max: EVAL_RUN_RATE_MAX,
          timeWindow: '1 minute',
          keyGenerator: workspaceRateLimitKey(container),
        },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const run = await service.startRun(workspaceId, req.params.id);
      return reply.code(202).send(run);
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: z.array(EvalRunSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.params.id);
    },
  );

  // Registered before `/eval-runs/:id` so `compare` is not read as an id.
  app.get(
    '/eval-runs/compare',
    { schema: { querystring: EvalCompareQuery, response: { 200: EvalCompare } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.compare(workspaceId, req.query);
    },
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: EvalRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getRun(workspaceId, req.params.id);
    },
  );

  app.get('/eval/dashboard', { schema: { response: { 200: EvalDashboard } } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.dashboard(workspaceId);
  });
}
