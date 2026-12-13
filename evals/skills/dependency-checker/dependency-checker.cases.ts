import type { SkillCase } from "../../src/index.js";

// This skill's job is to analyze real files (package.json, tsconfig.json, node_modules sizes),
// but "quality" cases run with no tools (skillTask measures the SKILL.md content in isolation —
// see tasks.ts). So each prompt inlines a small synthetic dataset the skill can reason over
// directly, standing in for what the skill would normally gather itself with Read/Bash/Grep.

const REPO_DATA = `Here is the data you'd normally gather yourself — treat it as already collected, and produce the report directly from it (do not ask for tool access or more data).

server/package.json dependencies: fastify@5.1.0, drizzle-orm@0.36.0, zod@3.23.8, pg@8.13.0, moment@2.30.1
server/package.json devDependencies: vitest@2.1.4, typescript@5.6.3, tsx@4.19.0, testcontainers@10.13.2, @testcontainers/postgresql@10.13.2
client/package.json dependencies: next@15.0.3, react@19.0.0, react-dom@19.0.0, @tanstack/react-query@5.59.0, zod@3.22.4, date-fns@4.1.0
client/package.json devDependencies: vitest@2.1.4, typescript@5.6.3, tailwindcss@3.4.14
reviewer-core/package.json dependencies: zod@3.24.1
reviewer-core/package.json devDependencies: typescript@5.6.3, vitest@2.1.4
e2e/package.json dependencies: (none runtime)
e2e/package.json devDependencies: playwright@1.48.2, typescript@5.6.3
evals/package.json dependencies: @anthropic-ai/claude-agent-sdk@0.2.3, zod@4.1.5
evals/package.json devDependencies: vitest@2.1.4, typescript@5.6.3

Peer requirements (from node_modules/<pkg>/package.json):
- next@15.0.3 peerDependencies: react ^19, react-dom ^19
- @anthropic-ai/claude-agent-sdk@0.2.3 peerDependencies: zod ^4.0.0
- @testcontainers/postgresql@10.13.2 dependencies: testcontainers ^10.13.2

Installed sizes (du -sh):
server/node_modules/moment: 4.2M
server/node_modules/drizzle-orm: 8.1M
server/node_modules/fastify: 6.5M
server/node_modules/pg: 3.8M
server/node_modules/zod: 2.1M
server/node_modules/testcontainers: 7.4M
client/node_modules/next: 132M
client/node_modules/react-dom: 6.9M
client/node_modules/date-fns: 22M
client/node_modules/zod: 1.9M
reviewer-core/node_modules/zod: 2.2M
e2e/node_modules/playwright: 210M
evals/node_modules/@anthropic-ai/claude-agent-sdk: 48M
evals/node_modules/zod: 3.4M

Raw import grep (every distinct package specifier imported per package; files counted):
- server/src: fastify (14 files), drizzle-orm (22), zod (31), pg (2), "@devdigest/shared" (18), "../../../reviewer-core/src/pipeline.js" (1: server/src/services/review-service.ts)
- server/test: vitest (40), @testcontainers/postgresql (3)
- client/src: next (25), react (60), @tanstack/react-query (12), zod (9), date-fns (4), "@devdigest/shared" (15)
- reviewer-core/src: zod (11)
- reviewer-core/test: vitest (4), "../../server/src/adapters/mocks.js" (1: reviewer-core/test/run.test.ts)
- e2e: playwright (6)
- evals/src: @anthropic-ai/claude-agent-sdk (3), zod (5), vitest (8) — evals does not import @devdigest/shared

Path aliases (tsconfig.json "paths"):
- server: "@devdigest/shared" -> server/src/vendor/shared
- client: "@devdigest/shared" -> client/src/vendor/shared (vendored copy of server's)`;

export const cases: SkillCase[] = [
  {
    name: "full report follows the required 5-section structure with a Mermaid graph",
    kind: "quality",
    prompt: `Run a dependency check on this repo. I want the full report: graph, sizes, prioritized findings, recommendations.\n\n${REPO_DATA}`,
    grounding: ["```mermaid", "flowchart"],
    practices: [
      "the report has a section named 'Scope' listing which packages (client, server, reviewer-core, e2e, evals) were analyzed",
      "the report includes a Mermaid diagram (a fenced ```mermaid code block using flowchart) showing dependency relationships between packages",
      "the report has a section with a size breakdown table showing dependencies and their installed size, not just a vague size statement",
      "the report has a 'Findings & Priorities' section (or equivalently named) that groups findings under explicit severity tiers such as P0, P1, P2, or Info — not an unranked bullet list",
      "the report ends with a Summary section giving 3-5 concrete, actionable takeaways ordered by priority",
      "every finding names a specific package, dependency, or file rather than giving generic advice like 'consider optimizing dependencies'",
    ],
    threshold: 0.7,
    maxTurns: 10,
  },
  {
    name: "distinguishes internal (path-alias) dependencies from external npm dependencies",
    kind: "quality",
    prompt: `This repo isn't a monorepo — server, client, reviewer-core, e2e and evals share code via TypeScript path aliases, not workspace:* packages. Analyze our dependencies, including how these packages depend on each other internally.\n\n${REPO_DATA}`,
    practices: [
      "the answer explicitly distinguishes internal cross-package dependencies (the @devdigest/shared path alias and the direct relative import into reviewer-core/src/pipeline.js) from external npm package dependencies, rather than treating them as the same kind of dependency",
      "the answer flags server/src/services/review-service.ts importing reviewer-core/src/pipeline.js by relative path instead of through reviewer-core's public entry point as a P0-tier or otherwise explicitly called-out issue",
      "the answer does not claim these packages are linked via workspace:* or pnpm workspaces, since the project explicitly is not a monorepo",
      "reviewer-core/test/run.test.ts importing ../../server/src/adapters/mocks.js is identified as a separate cross-package relative import and ranked below the production one (e.g. P1 vs P0, because it is test-only), not ignored or lumped together with it",
      "client's vendored copy of @devdigest/shared (client/src/vendor/shared) is NOT presented as a defect to remove or deduplicate; it is treated as a deliberate choice (Info or a neutral note at most)",
    ],
    threshold: 0.6,
    maxTurns: 10,
  },
  {
    name: "severity tiers are used consistently and recommendations are specific, not vague",
    kind: "quality",
    prompt: `We suspect some npm dependencies are unused or duplicated across packages with different versions. Check our dependencies and tell me what to prioritize fixing first.\n\n${REPO_DATA}`,
    practices: [
      "findings are explicitly labeled with one of the defined severity tiers (P0, P1, P2, or Info) rather than left unranked",
      "the three different zod 3 versions (server 3.23.8, client 3.22.4, reviewer-core 3.24.1) are called out explicitly as version drift among the packages that share the zod contract",
      "evals' zod 4 is NOT reported as a P0 shared-contract mismatch: the answer attributes it to @anthropic-ai/claude-agent-sdk's peer requirement (zod ^4) and/or notes evals does not import @devdigest/shared, ranking it Info or similarly low",
      "react-dom in client is NOT reported as unused or as a removal candidate, since next requires it as a peer dependency even though nothing imports it directly",
      "server's direct testcontainers devDependency is identified as redundant (only @testcontainers/postgresql is imported, and it already depends on testcontainers), not left unmentioned",
      "moment being declared in server/package.json but absent from the import grep is called out explicitly as an unused dependency",
      "each recommendation names a specific package name and package.json/file location (e.g. server/package.json, moment, zod) rather than a generic suggestion",
      "removing a dependency (e.g. moment) is presented as a recommendation for the user to confirm, not something already executed",
    ],
    threshold: 0.6,
    maxTurns: 10,
  },
  {
    name: "narrow question gets a focused answer, not the full report",
    kind: "quality",
    prompt: `Quick question: is moment still used in server/? Can I drop it?\n\n${REPO_DATA}`,
    practices: [
      "the answer says moment is not imported anywhere in server (it is absent from the import grep) and recommends removing it from server/package.json with pnpm (e.g. `cd server && pnpm remove moment`), for the user to confirm",
      "the answer stays focused on moment: it does NOT produce the full five-section report (no Scope section, no Mermaid dependency graph, no repo-wide size table)",
      "the answer suggests a final check before removal (e.g. a grep for dynamic import or require of moment, then typecheck/tests)",
    ],
    threshold: 0.6,
    maxTurns: 10,
  },
];
