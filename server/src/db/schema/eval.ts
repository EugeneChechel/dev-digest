import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { findings } from './reviews';

// ============================================================ Eval / Conformance / Compose

// ============================================================ M6 Eval Pipeline

/** One row per agent: the eval dataset version, also the row locked by case CRUD / run creation. */
export const evalSets = pgTable('eval_sets', {
  agentId: uuid('agent_id')
    .primaryKey()
    .references(() => agents.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  datasetVersion: integer('dataset_version').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    sourceFindingId: uuid('source_finding_id').references(() => findings.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    notes: text('notes'),
    scope: text('scope', { enum: ['file', 'pr'] }).notNull(),
    inputDiff: text('input_diff').notNull(),
    prTitle: text('pr_title').notNull(),
    prBody: text('pr_body'),
    headSha: text('head_sha').notNull(),
    expectations: jsonb('expectations').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    agentCreatedIdx: index('eval_cases_agent_created_idx').on(t.agentId, t.createdAt),
    sourceFindingUq: uniqueIndex('eval_cases_source_finding_uq').on(t.sourceFindingId),
  }),
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['queued', 'running', 'done', 'failed'] }).notNull(),
    error: text('error'),
    config: jsonb('config').notNull(),
    datasetVersion: integer('dataset_version').notNull(),
    snapshotHash: text('snapshot_hash').notNull(),
    caseCount: integer('case_count').notNull(),
    casesFinished: integer('cases_finished').notNull().default(0),
    casesPassed: integer('cases_passed').notNull().default(0),
    casesErrored: integer('cases_errored').notNull().default(0),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationPassRate: doublePrecision('citation_pass_rate'),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    unlabelled: integer('unlabelled').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => ({
    agentCreatedIdx: index('eval_runs_agent_created_idx').on(t.agentId, t.createdAt.desc()),
    wsCreatedIdx: index('eval_runs_ws_created_idx').on(t.workspaceId, t.createdAt.desc()),
    // At most one active run per agent (S21 AC-30).
    activeUq: uniqueIndex('eval_runs_active_agent_uq')
      .on(t.agentId)
      .where(sql`status in ('queued','running')`),
  }),
);

export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    // Deliberately NO FK: results must outlive a deleted case (frozen snapshot).
    caseId: uuid('case_id').notNull(),
    caseSnapshot: jsonb('case_snapshot').notNull(),
    status: text('status', { enum: ['pending', 'scored', 'errored'] }).notNull(),
    passed: boolean('passed').notNull().default(false),
    result: jsonb('result'),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    error: text('error'),
  },
  (t) => ({
    runPositionUq: uniqueIndex('eval_run_results_run_position_uq').on(t.runId, t.position),
    caseIdx: index('eval_run_results_case_idx').on(t.caseId),
  }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
