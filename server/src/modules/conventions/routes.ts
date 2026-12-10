import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ConventionBulkRequest,
  ConventionCandidate,
  ConventionCandidateParams,
  ConventionCandidatePatch,
  ConventionCandidatesResponse,
  ConventionSkillRequest,
  RepoConventions,
  Skill,
} from '@devdigest/shared';
import { getContext, workspaceRateLimitKey } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

/**
 * conventions module — transport only (OA-F1).
 *   GET /repos/:id/conventions → repo-intel samples + convention files from the clone (never calls a model)
 *   GET   /repos/:id/conventions/candidates → stored scan state + candidates (no model, no git)
 *   POST  /repos/:id/conventions/extract → scan the repo (one model request), replace the pending candidates
 *   PATCH /repos/:id/conventions/candidates/:candidateId → accept / reject / undo / edit the rule
 *   POST  /repos/:id/conventions/candidates/bulk → accept_pending / reject_pending / reset_accepted
 *   POST  /repos/:id/conventions/skills → one skill from accepted candidates
 * The services are wired in the composition root (`container.conventions`, `container.conventionsExtractor`).
 * Per-route cap 30/min: it reads the disk and spawns git.
 */
export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.conventions;
  const extractor = container.conventionsExtractor;

  app.get(
    '/repos/:id/conventions',
    {
      schema: { params: IdParams, response: { 200: RepoConventions } },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.forRepo(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/conventions/candidates',
    { schema: { params: IdParams, response: { 200: ConventionCandidatesResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return extractor.list(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/conventions/extract',
    {
      schema: { params: IdParams, response: { 200: ConventionCandidatesResponse } },
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: workspaceRateLimitKey(container) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return extractor.extract(workspaceId, req.params.id);
    },
  );

  app.patch(
    '/repos/:id/conventions/candidates/:candidateId',
    {
      schema: { params: ConventionCandidateParams, body: ConventionCandidatePatch, response: { 200: ConventionCandidate } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return extractor.updateCandidate(workspaceId, req.params.id, req.params.candidateId, req.body);
    },
  );

  app.post(
    '/repos/:id/conventions/candidates/bulk',
    {
      schema: { params: IdParams, body: ConventionBulkRequest, response: { 200: ConventionCandidatesResponse } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return extractor.bulk(workspaceId, req.params.id, req.body.action);
    },
  );

  app.post(
    '/repos/:id/conventions/skills',
    { schema: { params: IdParams, body: ConventionSkillRequest, response: { 201: Skill } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const skill = await extractor.createSkill(workspaceId, req.params.id, req.body);
      return reply.code(201).send(skill);
    },
  );
}
