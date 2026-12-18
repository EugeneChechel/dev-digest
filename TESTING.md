# Testing & CI strategy

DevDigest is four independent packages (no workspace), so testing is organised
as **one suite per package**, each with its own CI workflow, runner, and path
filter. A package's suite runs only when that package (or a package it depends
on at type-check time) changes.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that
can break in that layer — one happy path plus the edge that actually matters per
workflow — and deliberately skips the rest. Concretely:

- **Test behaviour at the seams**, not implementation details. Routes, adapters,
  contracts, the review pipeline, the rendered component.
- **Mock the outside world.** LLMs, GitHub, and git are stubbed via
  `server/src/adapters/mocks.ts` so unit tests are hermetic and key-free.
- **One real integration per data-backed workflow**, against a real Postgres —
  not a mock DB — because the bugs there live in SQL, migrations, and wiring.
- **A few end-to-end browser flows** over the *main* user journeys, on seeded
  data, with no LLM in the loop.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Suite map

| Suite | Package | Kind | Runner | Workflow | Docker? |
|-------|---------|------|--------|----------|---------|
| client | `client/` | component / unit (jsdom) | vitest | `client.yml` | no |
| server-unit | `server/` | unit (hermetic) + architecture (dependency-cruiser) | vitest, depcruise | `server-unit.yml` | no |
| server-integration | `server/` | integration (real Postgres) | vitest | `server-integration.yml` | **yes** |
| reviewer-core | `reviewer-core/` | unit (engine) | vitest | `reviewer-core.yml` | no |
| mcp | `mcp/` | hermetic (in-memory MCP transport + fake API) + architecture (dependency-cruiser) | vitest, depcruise | `mcp.yml` | no |
| e2e web | `e2e/` | browser e2e (deterministic) | agent-browser + `run.ts` | `e2e-web.yml` | yes (stack) |

## What each suite covers

**client** — components render and react to interaction (React Testing Library
+ jsdom). `fetch` is mocked; no API, DB, or browser. Covers the PR-review
surface (list, diff, findings, run controls) and the agent editor.

**server-unit** — the DB-free majority: adapters, prompt assembly, grounding,
repo-intel ranking & indexing, pricing, route smoke. The `typecheck` job also
runs on Windows, which doubles as the `@ast-grep/napi` prebuilt gate (install
fails there if the win32 prebuilt is missing).
Its `architecture` job runs dependency-cruiser (`server/.dependency-cruiser.cjs`)
to enforce the onion layering; known legacy violations are baselined in
`server/.dependency-cruiser-known-violations.json`.

**Export to CI suites** (all under `server/test/`; the runner's logic is tested from the server because `agent-runner/` has no test runner of its own):

| Suite | Lane | Covers |
|---|---|---|
| `ci-domain.test.ts`, `github-ci.test.ts` | server-unit | file bundle, workflow template, artifact zip parsing, shared-contract parity; GitHub client calls against a `fetch` stub |
| `ci-runner.test.ts` | server-unit | imports `agent-runner/src/run.ts`: diff exclusion, exit codes, posting fallbacks, prompt injection through the PR title, reuse of an already posted result, the diff size limit |
| `ci-runner-bundle.test.ts` | server-unit | builds the bundle with `build.mjs --outfile <tmp>`, runs it against local HTTP stubs, checks that the OpenRouter key and the GitHub token are not in the bundle, the artifact or stdout/stderr |
| `ci.it.test.ts` | server-integration | preview, export (PR and zip), refresh and list on a real Postgres; uses a stub runner file (`ciRunnerPath`), not the built bundle |

On a real repo (not hermetic, creates a PR, needs `gh`): `scripts/ci-live-test.sh <owner/repo> [--require-check] [--check-reuse] [--cleanup]` checks the posted result, artifact repo id and commit, red check on a CRITICAL finding, no key in logs or artifact, and the run on CI Runs.

The `server-unit` lane installs `agent-runner` (`npm ci`) in both the `typecheck` job (which also runs `npm run typecheck` and `npm run build` there) and the `unit` job, because these tests import its source. `e2e-web` builds the bundle before it starts the API.

**server-integration** — the `*.it.test.ts` files. Each starts a real Postgres
(pgvector) via testcontainers, builds the Fastify app, migrates + seeds, and
drives routes end-to-end: reviews + run lifecycle (incl. grounding), agents CRUD,
repo-intel symbol clamping, pulls comments, settings models. They self-skip when
Docker is unavailable.

**reviewer-core** — the pure engine: `toReview` selection, prompt construction,
and a `run` with a stubbed model → grounded findings. No DB / GitHub / FS.

**mcp** — the stdio MCP server (`devdigest-mcp`). Tests connect an SDK `Client`
to the server over the in-memory transport; the API is a fake `fetch`, so there
is no live API, DB, LLM or GitHub. They cover `tools/list`, each tool's outcome
and error paths, polling/progress/abort, output wrapping, redaction and the
output cap. CI (`mcp.yml`, Node 22, npm) runs `typecheck`, `arch`, `build`, then
`test`. Path filters: `mcp/**`, `server/src/vendor/shared/**` (the alias target
of `@devdigest/shared`) and the workflow file. See [`mcp/README.md`](mcp/README.md).

**e2e web** — see `e2e/README.md`. Deterministic agent-browser flows over the
main journeys (boot → PR list → PR detail; agents) against a real seeded stack.
No `chat`, no model key. Flow `11-export-to-ci` walks the Export Wizard to the zip path (the stack has no GitHub token) and checks the installation on the CI tab and the empty `/ci-runs` page; it is a documented exception that writes one installation to the hermetic DB. `./scripts/e2e.sh` also isolates secrets: an empty
temp `DEVDIGEST_SECRETS_PATH` file and empty provider and GitHub keys, so no
real key can reach a flow.

## Running locally

```sh
# per package
cd client        && pnpm test           # + pnpm typecheck, pnpm arch (architecture guard)
cd reviewer-core && npm test
cd mcp           && npm test            # + npm run typecheck, npm run arch, npm run build

# server — the unit/integration split (see note below)
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'   # unit, no Docker
cd server && pnpm exec vitest run .it.test                      # integration, needs Docker
cd server && pnpm test                                          # both

# compact wrapper from the repo root (what the agents run): one line per check,
# first lines + log path on failure; picks a Node that dependency-cruiser accepts
scripts/check.sh server fast [files]          # typecheck + vitest related on changed files
scripts/check.sh client full [--build]        # typecheck + all unit + arch
scripts/check.sh server full --it             # + integration when Docker is up
scripts/setup-worktree.sh                     # new worktree: install every package, then all checks
node scripts/ac-coverage.mjs <plan|spec>      # which AC a test names ("S23 AC-5" in its title)

# browser e2e (needs the full stack + agent-browser CLI)
./scripts/dev.sh
npm i -g agent-browser && agent-browser install
cd e2e && npm install && npm test
```

## Conventions

- **Integration tests end in `*.it.test.ts`.** The unit lane excludes that glob
  (`vitest run --exclude '**/*.it.test.ts'`); the integration lane selects only
  it (`vitest run .it.test`). A DB-backed test that imports `test/helpers/pg.ts`
  must use the `.it.test.ts` suffix.
- **`server/package.json` is `skip-worktree`** (a local variant diverges from the
  committed file). CI therefore invokes the split with
  `pnpm exec vitest run …` rather than relying on committed `test:unit` /
  `test:integration` scripts.
- **Hermetic by default.** Reach for `src/adapters/mocks.ts` (MockLLMProvider,
  MockGitClient) rather than real network/keys.
- **E2E flows are deterministic batch JSON** (`e2e/flows/*.flow.json`) using
  only `--url` / `--text` / `find` locators — never the AI `chat` command.
- **CI is path-filtered per package.** Cross-package source aliases are encoded
  in each workflow's `paths:` (e.g. `reviewer-core/**` triggers `server-unit`
  because the server type-checks against `../reviewer-core/src`).
- **`server/clones/**` is runtime data** (git-ignored) and never collected by
  any suite.
