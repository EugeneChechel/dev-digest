import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CiExportInput,
  CiInstallation,
  CiPreview,
  CiPreviewInput,
  CiRefreshResult,
  CiRun,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';

const AgentFilter = z.object({ agent_id: z.string().uuid().optional() });

/**
 * ci module — transport only (OA-F1): Zod params/body from @devdigest/shared,
 * getContext(), one service call, status code.
 *   POST /agents/:id/export-ci/preview → CiPreview
 *   POST /agents/:id/export-ci         → CiExport, or application/zip for action "files"
 *   GET  /ci/installations?agent_id=   → CiInstallation[]
 *   GET  /ci/runs?agent_id=            → CiRun[] (latest 100)
 *   POST /ci/refresh                   → CiRefreshResult
 * The service is wired in the composition root (`container.ci`).
 */
export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.ci;

  app.post(
    '/agents/:id/export-ci/preview',
    { schema: { params: IdParams, body: CiPreviewInput, response: { 200: CiPreview } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.preview(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/agents/:id/export-ci',
    { schema: { params: IdParams, body: CiExportInput } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const outcome = await service.export(workspaceId, req.params.id, req.body);
      if (outcome.kind === 'zip') {
        return reply
          .type('application/zip')
          .header('content-disposition', 'attachment; filename="devdigest-ci.zip"')
          .send(Buffer.from(outcome.zip));
      }
      return outcome.result;
    },
  );

  app.get(
    '/ci/installations',
    { schema: { querystring: AgentFilter, response: { 200: z.array(CiInstallation) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listInstallations(workspaceId, req.query.agent_id);
    },
  );

  app.get(
    '/ci/runs',
    { schema: { querystring: AgentFilter, response: { 200: z.array(CiRun) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.query.agent_id);
    },
  );

  app.post('/ci/refresh', { schema: { response: { 200: CiRefreshResult } } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.refresh(workspaceId);
  });
}
