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

const AgentFilter = z.object({ agent: z.string().uuid().optional() });
const SearchQuery = z.object({
  q: z.string(),
  sort: z.string().default('ran_at'),
  page: z.coerce.number().default(1),
});
const AlertBody = z.object({ webhook_url: z.string(), run_id: z.string() });

/**
 * ci module — transport only (OA-F1): Zod params/body from @devdigest/shared,
 * getContext(), one service call, status code.
 *   POST /agents/:id/export-ci/preview → CiPreview
 *   POST /agents/:id/export-ci         → CiExport, or application/zip for action "files"
 *   GET  /ci/installations?agent=      → CiInstallation[]
 *   DELETE /ci/installations/:id       → 204
 *   GET  /ci/runs?agent=               → CiRun[] (latest 100)
 *   GET  /ci/runs/search?q=&sort=&page= → CiSearchHit[]
 *   GET  /ci/runs.csv?agent=           → text/csv
 *   POST /ci/alerts                    → webhook delivery result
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
      return service.listInstallations(workspaceId, req.query.agent);
    },
  );

  app.get(
    '/ci/runs',
    { schema: { querystring: AgentFilter, response: { 200: z.array(CiRun) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listRuns(workspaceId, req.query.agent);
    },
  );

  app.post('/ci/refresh', { schema: { response: { 200: CiRefreshResult } } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.refresh(workspaceId);
  });

  app.delete('/ci/installations/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(container, req);
    await service.uninstall(workspaceId, req.params.id);
    return reply.code(204).send();
  });

  app.get('/ci/runs/search', { schema: { querystring: SearchQuery } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.searchRuns(workspaceId, req.query.q, req.query.sort, req.query.page);
  });

  app.get('/ci/runs.csv', { schema: { querystring: AgentFilter } }, async (req, reply) => {
    const { workspaceId } = await getContext(container, req);
    const csv = await service.runsCsv(workspaceId, req.query.agent);
    return reply.type('text/csv').header('content-disposition', 'attachment; filename="ci-runs.csv"').send(csv);
  });

  app.post('/ci/alerts', { schema: { body: AlertBody } }, async (req) => {
    const { workspaceId } = await getContext(container, req);
    return service.sendFailureAlert(workspaceId, { webhookUrl: req.body.webhook_url, runId: req.body.run_id });
  });
}
