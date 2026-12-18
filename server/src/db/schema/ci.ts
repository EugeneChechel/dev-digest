import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { agentRuns } from './runs';

export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    /** File stem of the agent in the repo (`.devdigest/agents/<slug>.yaml`); stable across renames. */
    slug: text('slug').notNull(),
    /** Counts exports per repo; the workflow file is shared by all agents of the repo. */
    workflowVersion: integer('workflow_version').notNull(),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    agentRepoUq: uniqueIndex('ci_installations_agent_repo_uq').on(t.agentId, t.repo),
  }),
);

/**
 * 1:1 companion of an `agent_runs` row with `source = 'ci'`: the facts that table
 * has no column for. The run's status, cost and findings count live in `agent_runs`.
 */
export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentRunId: uuid('agent_run_id')
      .notNull()
      .unique()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
      onDelete: 'set null',
    }),
    repo: text('repo').notNull(),
    prNumber: integer('pr_number'),
    githubRunId: bigint('github_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    /** Slug the runner reported; kept for display after the agent is deleted. */
    agentSlug: text('agent_slug').notNull().default(''),
    verdict: text('verdict'),
    headSha: text('head_sha'),
    githubUrl: text('github_url'),
  },
  (t) => ({
    importUq: uniqueIndex('ci_runs_import_uq').on(
      t.workspaceId,
      t.repo,
      t.githubRunId,
      t.runAttempt,
      t.agentSlug,
    ),
    installationIdx: index('ci_runs_installation_idx').on(t.ciInstallationId),
  }),
);
