// ===== server/src/modules/pulls/routes.ts =====
import { eq, and } from 'drizzle-orm';
import { pulls } from '../../db/schema.js';
import { computeStaleness } from './helpers.js';

export default async function pullsRoutes(app) {
  app.get('/repos/:repoId/stale-pulls', async (req, reply) => {
    const { repoId } = req.params as { repoId: string };
    const db = app.container.db;
    const rows = await db.select().from(pulls).where(and(eq(pulls.repoId, repoId), eq(pulls.state, 'open')));
    if (rows.length === 0) {
      return reply.code(404).send({ msg: 'no pulls' });
    }
    const stale = rows.filter((r) => computeStaleness(r) > 14);
    return { stale };
  });
}

// ===== server/src/modules/pulls/helpers.ts =====
import type { PullRow } from '../../db/rows.js';
import { REVIEW_SLA_DAYS } from '../reviews/constants.js';

export function computeStaleness(pull: PullRow): number {
  const ageMs = Date.now() - pull.updatedAt.getTime();
  return Math.floor(ageMs / 86_400_000) - REVIEW_SLA_DAYS;
}

// ===== server/src/modules/pulls/notify.service.ts =====
import { Octokit } from '@octokit/rest';

export class StaleNotifyService {
  constructor(private container: any) {}
  async pingAuthors(owner: string, repo: string, prNumbers: number[]) {
    const gh = new Octokit({ auth: process.env.GITHUB_TOKEN });
    for (const n of prNumbers) {
      await gh.issues.createComment({ owner, repo, issue_number: n, body: 'This PR is stale' });
    }
  }
}
