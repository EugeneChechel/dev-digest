import 'dotenv/config';
import { createDb, type Db } from './client.js';
import * as t from './schema.js';
import { eq, and, asc } from 'drizzle-orm';
import {
  GENERAL_REVIEWER_PROMPT,
  SECURITY_REVIEWER_PROMPT,
  PERFORMANCE_REVIEWER_PROMPT,
  ARCHITECTURE_REVIEWER_PROMPT,
  TEST_QUALITY_REVIEWER_PROMPT,
} from './seed-prompts.js';
import { TEST_QUALITY_SKILLS } from './seed-skills.js';
import type { RunTrace } from '@devdigest/shared';

/** Default provider/model for the built-in reviewer agents. */
const DEFAULT_PROVIDER = 'openrouter' as const;
const DEFAULT_MODEL = 'deepseek/deepseek-v4-flash';

/** M2 — the agent the seeded skills are linked to. */
const TEST_QUALITY_AGENT_NAME = 'Test Quality Reviewer';

/**
 * Seed the starter's demo data. Idempotent: re-running upserts the default
 * workspace/user and the demo fixtures.
 *
 * Seeds: default workspace + system user + membership, default settings,
 * demo repo (acme/payments-api), PR #482 with files/commits, a sample review
 * with a few findings, and the three built-in agents (General + Security +
 * Performance), all on the default openrouter/deepseek-v4-flash provider+model.
 *
 * Later milestones populate the other tables (skills, conventions, memory, eval,
 * …) once their features are built — they start empty here.
 */

export const DEFAULT_WORKSPACE_NAME = 'default';
export const SYSTEM_USER_EMAIL = 'you@local';

export async function seed(db: Db): Promise<{ workspaceId: string; userId: string }> {
  // ---- workspace + user (no-auth defaults) ----
  let [ws] = await db
    .select()
    .from(t.workspaces)
    .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
  if (!ws) {
    [ws] = await db
      .insert(t.workspaces)
      .values({ name: DEFAULT_WORKSPACE_NAME })
      .returning();
  }
  const workspaceId = ws!.id;

  let [user] = await db.select().from(t.users).where(eq(t.users.email, SYSTEM_USER_EMAIL));
  if (!user) {
    [user] = await db
      .insert(t.users)
      .values({ email: SYSTEM_USER_EMAIL, name: 'You' })
      .returning();
  }
  const userId = user!.id;

  await db
    .insert(t.workspaceMembers)
    .values({ workspaceId, userId, role: 'owner' })
    .onConflictDoNothing();

  // ---- default settings ----
  const defaultSettings: Record<string, unknown> = {
    polling_interval_min: 5,
    theme: 'dark',
    density: 'regular',
    sync_to_folder: true,
  };
  for (const [key, value] of Object.entries(defaultSettings)) {
    await db
      .insert(t.settings)
      .values({ workspaceId, userId, key, value })
      .onConflictDoNothing();
  }

  // ---- demo repo (acme/payments-api) ----
  let [repo] = await db
    .select()
    .from(t.repos)
    .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, 'acme/payments-api')));
  if (!repo) {
    [repo] = await db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'acme',
        name: 'payments-api',
        fullName: 'acme/payments-api',
        defaultBranch: 'main',
        clonePath: null,
        createdBy: userId,
      })
      .returning();
  }
  const repoId = repo!.id;

  // ---- PR #482 (rate limiting) ----
  let [pr] = await db
    .select()
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.repoId, repoId), eq(t.pullRequests.number, 482)));
  if (!pr) {
    [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 482,
        title: 'Add rate limiting to public API endpoints',
        author: 'marisa.koch',
        branch: 'feat/rate-limit-public',
        base: 'main',
        headSha: 'a1b2c3d4e5f6',
        additions: 247,
        deletions: 38,
        filesCount: 9,
        status: 'needs_review',
        body: 'Add rate limiting to public API endpoints to prevent abuse from unauthenticated clients.',
      })
      .returning();

    // pr_files (subset)
    await db.insert(t.prFiles).values([
      {
        prId: pr!.id,
        path: 'src/middleware/ratelimit.ts',
        additions: 84,
        deletions: 0,
        status: 'added',
      },
      {
        prId: pr!.id,
        path: 'src/api/public/webhooks.ts',
        additions: 31,
        deletions: 6,
        status: 'modified',
      },
      {
        prId: pr!.id,
        path: 'src/config.ts',
        additions: 4,
        deletions: 0,
        status: 'modified',
        // new-side lines 8-9 context, 10-13 added (line 12 = the seeded CRITICAL finding), 14 context
        patch: [
          '@@ -8,3 +8,7 @@ export const config = {',
          '   port: 3001,',
          '   host: 0.0.0.0,',
          "+  rateLimitMax: 100,",
          "+  rateLimitWindowMs: 60000,",
          "+  stripeKey: 'sk_live_xxx',",
          "+  rateLimitEnabled: true,",
          '   logLevel: info,',
        ].join('\n'),
      },
      {
        prId: pr!.id,
        path: 'src/api/users.ts',
        additions: 7,
        deletions: 2,
        status: 'modified',
      },
    ]);

    // pr_commits
    await db.insert(t.prCommits).values({
      prId: pr!.id,
      sha: 'a1b2c3d4e5f6',
      message: 'Add token-bucket rate limiter',
      author: 'marisa.koch',
    });

    // a sample review + findings so the PR shows results before the first run
    const [review] = await db
      .insert(t.reviews)
      .values({
        workspaceId,
        prId: pr!.id,
        kind: 'review',
        verdict: 'request_changes',
        summary:
          'Solid middleware approach, but a Stripe secret key is committed in plaintext and the user-list endpoint introduces an N+1 query under the new limiter.',
        score: 61,
        model: 'seed',
      })
      .returning();

    await db.insert(t.findings).values([
      {
        reviewId: review!.id,
        file: 'src/config.ts',
        startLine: 12,
        endLine: 12,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key in commit',
        rationale: 'Line 12 contains a literal `sk_live_` Stripe secret key.',
        suggestion: 'Move to env var and rotate the key immediately.',
        confidence: 0.98,
      },
      {
        reviewId: review!.id,
        file: 'src/api/users.ts',
        startLine: 45,
        endLine: 52,
        severity: 'WARNING',
        category: 'perf',
        title: 'N+1 query in user list endpoint',
        rationale: 'Loop issues one query per user → N+1.',
        suggestion: 'Use a single IN query and group in memory.',
        confidence: 0.86,
      },
    ]);
  }

  // ---- built-in agents (starter presets; Architecture Reviewer is opt-in) ----
  // Prompt bodies live in ./seed-prompts.ts (mirrored in docs/agent-prompts/*.md).
  const seedAgents: Array<typeof t.agents.$inferInsert> = [
    {
      workspaceId,
      name: 'General Reviewer',
      description: 'Reviews a PR diff for bugs, correctness, and clarity.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: GENERAL_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Security Reviewer',
      description: 'Flags secrets, injection, SSRF and the lethal trifecta before merge.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: SECURITY_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Performance Reviewer',
      description: 'Catches N+1 queries, missing indexes, and hot-path allocations.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: PERFORMANCE_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Architecture Reviewer',
      description: 'Enforces onion layering: inward-only imports, thin routes, atomic use cases.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: ARCHITECTURE_REVIEWER_PROMPT,
      // Opt-in: enabling it adds one more model call to every review run.
      enabled: false,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: TEST_QUALITY_AGENT_NAME,
      description: 'Checks test quality: untested branches, missing corner cases, over-mocking, flakiness.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: TEST_QUALITY_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
  ];
  for (const a of seedAgents) {
    const [existing] = await db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, a.name)));
    if (!existing) await db.insert(t.agents).values(a);
  }

  await seedSkills(db, workspaceId);
  if (pr) await seedMultiAgentRun(db, workspaceId, pr);

  return { workspaceId, userId };
}

/** The demo's multi-agent run: two reviewers that disagree on the same spot of PR #482. */
const MULTI_AGENT_SEED = [
  {
    agentName: 'General Reviewer',
    verdict: 'request_changes',
    score: 70,
    summary: 'Config change looks fine overall, but a credential-like literal slipped in.',
    durationMs: 8200,
    tokensIn: 3100,
    tokensOut: 420,
    costUsd: 0.0041,
    findings: [
      {
        file: 'src/config.ts',
        startLine: 12,
        endLine: 12,
        severity: 'WARNING' as const,
        category: 'security' as const,
        title: 'Credential-like literal in config',
        rationale: 'Line 12 holds a literal that looks like a secret; configuration should come from the environment.',
        suggestion: 'Read it from process.env.',
        confidence: 0.7,
      },
    ],
  },
  {
    agentName: 'Security Reviewer',
    verdict: 'request_changes',
    score: 38,
    summary: 'A live Stripe secret key is committed in plaintext, and the limiter trusts a spoofable header.',
    durationMs: 11400,
    tokensIn: 3300,
    tokensOut: 610,
    costUsd: 0.0058,
    findings: [
      {
        file: 'src/config.ts',
        startLine: 11,
        endLine: 12,
        severity: 'CRITICAL' as const,
        category: 'security' as const,
        title: 'Hardcoded Stripe secret key',
        rationale: 'Line 12 contains a literal `sk_live_` Stripe secret key that is now in git history.',
        suggestion: 'Move it to an environment variable and rotate the key immediately.',
        confidence: 0.97,
      },
      {
        file: 'src/middleware/ratelimit.ts',
        startLine: 30,
        endLine: 34,
        severity: 'WARNING' as const,
        category: 'security' as const,
        title: 'Rate limit keyed on spoofable X-Forwarded-For',
        rationale: 'The bucket key is taken from a client-supplied header, so an attacker can rotate it to bypass the limit.',
        suggestion: 'Key on the socket address or a trusted proxy header.',
        confidence: 0.8,
      },
    ],
  },
];

/**
 * One multi-agent run on the demo PR (two `done` runs, reviews, findings, traces).
 * Idempotent: skipped when the PR already has one. `model: 'seed'` keeps these runs out
 * of the run estimates, and everything is stamped older than the seeded single review so
 * that review stays the newest run of the PR.
 */
async function seedMultiAgentRun(
  db: Db,
  workspaceId: string,
  pr: typeof t.pullRequests.$inferSelect,
): Promise<void> {
  const [existing] = await db
    .select({ id: t.multiAgentRuns.id })
    .from(t.multiAgentRuns)
    .where(eq(t.multiAgentRuns.prId, pr.id));
  if (existing) return;

  const [oldest] = await db
    .select({ createdAt: t.reviews.createdAt })
    .from(t.reviews)
    .where(eq(t.reviews.prId, pr.id))
    .orderBy(asc(t.reviews.createdAt))
    .limit(1);
  const base = (oldest?.createdAt ?? new Date()).getTime() - 60 * 60 * 1000;

  // One transaction: an interrupted seed must not leave a half-written run behind.
  await db.transaction(async (tx) => {
    const agentRows = await tx.select().from(t.agents).where(eq(t.agents.workspaceId, workspaceId));
    const [multi] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId: pr.id, headSha: pr.headSha, ranAt: new Date(base) })
      .returning({ id: t.multiAgentRuns.id });

    for (const [position, seedRun] of MULTI_AGENT_SEED.entries()) {
      const at = new Date(base + position * 1000);
      const agent = agentRows.find((a) => a.name === seedRun.agentName);
      const [run] = await tx
        .insert(t.agentRuns)
        .values({
          workspaceId,
          agentId: agent?.id ?? null,
          prId: pr.id,
          ranAt: at,
          provider: DEFAULT_PROVIDER,
          model: 'seed',
          durationMs: seedRun.durationMs,
          tokensIn: seedRun.tokensIn,
          tokensOut: seedRun.tokensOut,
          costUsd: seedRun.costUsd,
          status: 'done',
          findingsCount: seedRun.findings.length,
          grounding: `${seedRun.findings.length}/${seedRun.findings.length} passed`,
          score: seedRun.score,
          blockers: seedRun.findings.filter((f) => f.severity === 'CRITICAL').length,
          multiAgentRunId: multi!.id,
          agentName: seedRun.agentName,
          position,
        })
        .returning({ id: t.agentRuns.id });

      const [review] = await tx
        .insert(t.reviews)
        .values({
          workspaceId,
          prId: pr.id,
          agentId: agent?.id ?? null,
          runId: run!.id,
          kind: 'review',
          verdict: seedRun.verdict,
          summary: seedRun.summary,
          score: seedRun.score,
          model: 'seed',
          createdAt: at,
        })
        .returning({ id: t.reviews.id });
      await tx.insert(t.findings).values(
        seedRun.findings.map((f) => ({
          reviewId: review!.id,
          file: f.file,
          startLine: f.startLine,
          endLine: f.endLine,
          severity: f.severity,
          category: f.category,
          title: f.title,
          rationale: f.rationale,
          suggestion: f.suggestion,
          confidence: f.confidence,
        })),
      );

      const trace: RunTrace = {
        config: {
          agent: seedRun.agentName,
          version: '1',
          provider: DEFAULT_PROVIDER,
          model: 'seed',
          pr: pr.number,
          source: 'local',
        },
        stats: {
          duration_ms: seedRun.durationMs,
          tokens_in: seedRun.tokensIn,
          tokens_out: seedRun.tokensOut,
          cost_usd: seedRun.costUsd,
          findings: seedRun.findings.length,
          grounding: `${seedRun.findings.length}/${seedRun.findings.length} passed`,
        },
        prompt_assembly: { system: '', skills: null, memory: null, specs: null, user: '' },
        tool_calls: [],
        raw_output: '',
        memory_pulled: [],
        specs_read: [],
        log: [
          { t: '00:00:00', kind: 'info', msg: `Starting review with agent "${seedRun.agentName}"` },
          { t: '00:00:01', kind: 'tool', msg: 'Loading PR diff' },
          { t: '00:00:08', kind: 'result', msg: `Persisted review with ${seedRun.findings.length} finding(s)` },
        ],
      };
      await tx.insert(t.runTraces).values({ runId: run!.id, trace });
    }
  });
}

/**
 * M2 — built-in skills (+ v1 snapshot) and their links to the Test Quality
 * Reviewer. Idempotent: skills are matched by name, and links are only written
 * when the agent has none (so a user's own linking/ordering is never reset).
 */
async function seedSkills(db: Db, workspaceId: string): Promise<void> {
  const skillIds: string[] = [];
  for (const sk of TEST_QUALITY_SKILLS) {
    const [existing] = await db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, sk.name)));
    if (existing) {
      skillIds.push(existing.id);
      continue;
    }
    const [row] = await db
      .insert(t.skills)
      .values({ workspaceId, ...sk, source: 'manual', enabled: true, version: 1 })
      .returning({ id: t.skills.id });
    await db.insert(t.skillVersions).values({ skillId: row!.id, version: 1, body: sk.body });
    skillIds.push(row!.id);
  }

  const [agent] = await db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, TEST_QUALITY_AGENT_NAME)));
  if (!agent) return;
  const links = await db
    .select({ skillId: t.agentSkills.skillId })
    .from(t.agentSkills)
    .where(eq(t.agentSkills.agentId, agent.id));
  if (links.length > 0) return;
  await db
    .insert(t.agentSkills)
    .values(skillIds.map((skillId, order) => ({ agentId: agent.id, skillId, order })));
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const handle = createDb(url);
  seed(handle.db)
    .then(async (r) => {
      console.log('✓ seeded', r);
      await handle.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('✗ seed failed:', err);
      await handle.close();
      process.exit(1);
    });
}
