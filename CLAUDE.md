# DevDigest — agent guide

Local-first AI pull-request review. Human overview, architecture diagram and
roadmap: [README.md](README.md). Test strategy and CI lanes: [TESTING.md](TESTING.md).

## Modules

Each module has its own `CLAUDE.md` (loaded when you work inside it). Read it
before changing that module.

| Module | Package | What it is | Agent guide |
|--------|---------|------------|-------------|
| `server/` | `@devdigest/api` | Fastify 5 API + Drizzle/Postgres (pgvector), repo-intel | [server/CLAUDE.md](server/CLAUDE.md) |
| `client/` | `@devdigest/web` | Next.js 15 studio UI | [client/CLAUDE.md](client/CLAUDE.md) |
| `reviewer-core/` | `@devdigest/reviewer-core` | Pure engine: diff → prompt → LLM → grounded findings | [reviewer-core/CLAUDE.md](reviewer-core/CLAUDE.md) |
| `e2e/` | `@devdigest/e2e` | Deterministic browser e2e (agent-browser) | [e2e/CLAUDE.md](e2e/CLAUDE.md) |
| `agent-runner/` | `@devdigest/agent-runner` | CI runner bundled into the user's repo by Export to CI (npm) | [agent-runner/README.md](agent-runner/README.md) |

## Global rules

- **No monorepo workspace.** Every module is a standalone package with its own
  lockfile. Install and run commands from inside the module directory.
  `server/` and `client/` use **pnpm**; `reviewer-core/`, `e2e/` and `agent-runner/` use **npm**.
- **Cross-package code is shared through tsconfig path aliases**, not published
  packages (`@devdigest/shared`, `@devdigest/reviewer-core`, `@devdigest/ui`).
- **Zod contracts live in `@devdigest/shared`.** Don't redefine a contract
  locally; extend the shared one.
- **Secrets never go in git or the DB.** Keys go through the server's
  `SecretsProvider` (`~/.devdigest/secrets.json`) with `process.env` as a fallback.
- **Tests stay hermetic.** No real LLM or GitHub calls in any suite.
- **Dev bootstrap:** `./scripts/dev.sh`. Hermetic e2e: `./scripts/e2e.sh`.
  Module checks with compact output: `scripts/check.sh <module> fast [files]`
  (typecheck + related tests) or `full [--build] [--it]` (typecheck + unit + arch).
  Never run `docker compose down -v` against the dev DB; it deletes real data.

## Documentation layout (every module)

| Path | Purpose | When to read / write |
|------|---------|----------------------|
| `<module>/README.md` | Human overview, diagrams, commands | Read first for orientation |
| `<module>/docs/` | Deep dives, architecture decisions (ADRs) | Read before structural changes; add an ADR for non-obvious decisions |
| `<module>/INSIGHTS.md` | Gotchas and lessons learned (7 fixed sections, append-only) | Imported into the module's CLAUDE.md; written only via the `engineering-insights` skill |

Repo-wide docs: [docs/agent-prompts/](docs/agent-prompts/README.md) (built-in
reviewer prompts, model choice).

## Session protocol

1. **Before work** (after the user's prompt): use the `engineering-insights` skill
   to read the target module's `INSIGHTS.md` and state the top 3 points relevant
   to the task.
2. **Before finishing a non-trivial task**: run `engineering-insights`. Write
   only what is new and non-obvious; writing nothing is fine. Do not skip this step.
3. `INSIGHTS.md` is **append-only**: never edit or delete existing entries.

## Agents

Project subagents live in `.claude/agents/`. The map is [.claude/agents/README.md](.claude/agents/README.md):
roles, permissions, and the implementation-planner ↔ implementer step-type contract.

- The user drives the pipeline with skills: `/sdd [requirements] [--spec …] [--design …]`
  runs everything end to end (spec → plan → execution → review → fix rounds → docs,
  resumable with `--resume <slug>`); `/new-spec <feature>` and `/run-plan <plan path>` run
  one phase each. Without them, follow the same steps by hand.
- Feature without an `approved` spec: `spec-creator` with `Фаза: analysis` (writes
  nothing) → if it asks for research (`R-n`), run `researcher` for each request —
  independent ones in parallel — and pass the reports on → show its questions and
  proposals to the user, collect answers → `spec-creator` with `Фаза: write`, the
  answers and the research reports → spec in `specs/<module>/` as `draft` (show its
  lint result, traceability and self-check) → user approves → set `Status: approved`.
  Only then plan.
- Spec defect found later (e.g. by `implementation-planner`): set the spec back to
  `draft`, add header line 6 `Revision: R<n> · YYYY-MM-DD · <reason>`, rerun
  `spec-creator` (`write`) with the findings, get approval again, rerun the planner.
  A changed decision is a new spec with `Supersedes:` instead.
- Feature or non-trivial change: `researcher` (only if external facts are needed)
  → `implementation-planner` (works from an `approved` spec or, for technical
  changes, the task's requirements; never writes specs) → if it returns
  «Потрібні уточнення», ask the user and rerun it → save the plan in
  [docs/plans/](docs/plans/README.md) as `draft` → show its requirement analysis
  and recommendations, and **ask the user which execution mode to use**
  (`multi-agent` or `single-agent`, planner's recommendation first) → user
  approves → set `approved` and `Режим` → continue by mode.
- `single-agent`: the main session executes every plan step and every
  «Передача іншим агентам» row itself in one pass, with the same per-step checks;
  no subagents; reviewers only if the user asks (without them the plan stops at
  `implemented`).
- `multi-agent` (`/run-plan`): `implementer` per plan chunk → `implemented` →
  `plan-verifier` (`Прохід: completeness`; gaps go back to `implementer` in
  `Режим: fix`) → `test-writer` (if the plan hands off tests) → `/code-review high`
  and, for untrusted input / auth / secrets, `/security-review` → `architecture-reviewer`
  ∥ `plan-verifier` (`Прохід: final`) ∥ cross-vendor review (`scripts/cross-review.sh`:
  non-Claude models on our engine, findings `XR-n`, SKIPPED without an OpenRouter key)
  on the same range → show all findings → fixes via `implementer` (`Режим: fix`),
  reviewers rerun on the delta only → `verified` (needs `VERIFIED`, `PASS`, and every
  code/security finding and blocking XR finding fixed or accepted by the user) → `doc-writer`.
- Pass the plan and report **paths**, not summaries. Subagents don't see this conversation.
- Show the implementer's report (step statuses, command evidence) to the user
  before starting reviews. Don't commit unless the user asks; the exception is
  `/run-plan`, which makes `wip(<slug>)` checkpoint commits between stages on a
  feature branch (never on main, never pushed; squash is offered at the end).
- Don't auto-fix reviewer findings; show them with evidence first. Exception: the
  classes the user pre-approved with `--auto-fix blocking|all` on `/sdd` or `/run-plan`
  (still shown in the round summary; `pre_existing` findings are never auto-fixed).

## Workflow

1. Find the spec in `specs/<module>/` (format, rules, index: [specs/README.md](specs/README.md)).
   If the feature has none, create it with the `spec-creator` agent (see Agents).
2. Read the module's `CLAUDE.md`, `README.md` and the relevant `docs/`.
3. Implement and test inside the module; keep CI lanes green (see TESTING.md).
4. Learned something a future session would trip over? Run the
   `engineering-insights` skill to append it to `<module>/INSIGHTS.md`.
   Behaviour changed? Update the README or `docs/`.
