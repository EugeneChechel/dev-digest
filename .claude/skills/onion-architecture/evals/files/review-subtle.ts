// Proposed change: "label sync" feature. Five files concatenated. Hypothetical, not in the repo.

// ===== server/src/modules/labels/service.ts =====
import PQueue from 'p-queue';
import { z } from 'zod';
import type { GitHubClient } from '@devdigest/shared';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { workspaceScope } from '../_shared/context.js';
import { NotFoundError } from '../../platform/errors.js';
import type { LabelsStore } from './ports.js';
import { normaliseLabel } from './helpers.js';

const LabelInput = z.object({ name: z.string().min(1), color: z.string() });

export class LabelsService {
  private queue = new PQueue({ concurrency: 4 });

  constructor(
    private readonly deps: { store: LabelsStore; github: GitHubClient; uow: UnitOfWork },
  ) {}

  async syncLabels(workspaceId: string, repoId: string) {
    const repo = await this.deps.store.findRepo(workspaceScope(workspaceId), repoId);
    if (!repo) throw new NotFoundError('repo');

    return this.deps.uow.run(async (tx) => {
      await this.deps.store.deleteLabels(repoId, tx);
      const remote = await this.deps.github.listLabels(repo.owner, repo.name);
      const labels = remote.map((l) => normaliseLabel(LabelInput.parse(l)));
      await Promise.all(labels.map((l) => this.queue.add(() => this.deps.store.insertLabel(repoId, l, tx))));
      return { count: labels.length, statusCode: 201 };
    });
  }
}

// ===== server/src/modules/labels/repository.ts =====
import { eq } from 'drizzle-orm';
import { labels } from '../../db/schema.js';
import type { Db } from '../../db/client.js';
import type { LabelsStore } from './ports.js';

export class LabelsRepository implements LabelsStore {
  constructor(private db: Db) {}

  async replaceAll(repoId: string, rows: { name: string; color: string }[]) {
    await this.db.transaction(async (tx) => {
      await tx.delete(labels).where(eq(labels.repoId, repoId));
      await tx.insert(labels).values(rows.map((r) => ({ ...r, repoId })));
    });
    return this.db.select().from(labels).where(eq(labels.repoId, repoId)); // returns raw rows
  }
  // findRepo, deleteLabels, insertLabel ... (each takes tx?: TxHandle) omitted
}

// ===== server/src/modules/labels/jobs.ts =====
import { eq } from 'drizzle-orm';
import { repos } from '../../db/schema.js';
import type { Container } from '../../platform/container.js';

export function registerLabelJobs(container: Container) {
  container.jobs.register('labels.sync-all', async () => {
    const all = await container.db.select().from(repos).where(eq(repos.archived, false));
    for (const r of all) await container.labels.syncLabels(r.workspaceId, r.id);
  });
}

// ===== server/src/adapters/github/labels.ts =====
import type { Octokit } from '@octokit/rest';
import { LabelsService } from '../../modules/labels/service.js';

export async function listLabels(gh: Octokit, owner: string, repo: string) {
  const res = await gh.issues.listLabelsForRepo({ owner, repo, per_page: 100 });
  return res.data.map((l) => ({ name: l.name, color: l.color }));
}
export type LabelSyncResult = Awaited<ReturnType<LabelsService['syncLabels']>>;

// ===== reviewer-core/src/prompt/labels.ts =====
import { normaliseLabel } from '../../../server/src/modules/labels/helpers.js';

export const labelHint = (names: string[]) =>
  `PR labels: ${names.map((n) => normaliseLabel({ name: n, color: '' }).name).join(', ')}`;
