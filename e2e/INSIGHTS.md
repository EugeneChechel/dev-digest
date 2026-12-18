# e2e — insights

Gotchas and lessons learned. Imported into CLAUDE.md, so keep it lean (~80 lines).
**Append-only**, written by the `engineering-insights` skill (`.claude/skills/engineering-insights`).
Format: `- **YYYY-MM-DD · title** → why → ALWAYS/NEVER do X. _(evidence: path + symbol)_` (one line, no line numbers).
Never edit or delete entries in a session; supersede with a new dated entry. Pruning is a human task.

## What Works

## What Doesn't Work
- **Never `docker compose down -v` to reset** → it deletes the `devdigest_pgdata` volume with real imported repos.
- **2026-12-06 · A flow that clicks Generate is only hermetic under ./scripts/e2e.sh** → the API otherwise reads the developer's ~/.devdigest/secrets.json and env keys, so the click makes a real paid model call; e2e.sh points DEVDIGEST_SECRETS_PATH at an empty temp file and blanks provider/GitHub keys → NEVER run write flows (08, 09) via `npm test` against a dev stack with keys. _(evidence: scripts/e2e.sh, e2e/flows/09-pr-brief.flow.json)_
- **2026-12-10 · ./scripts/e2e.sh starts `next dev` in client/ while the user's dev server runs** → both write client/.next (default distDir), which breaks the running dev server (see client INSIGHTS on build vs dev) → NEVER run e2e.sh while `pnpm dev` is up on :3000 unless distDir is isolated; mark new flows as not run instead. _(evidence: scripts/e2e.sh, client/next.config.mjs)_

## Codebase Patterns
- **Flows moved from `specs/` to `flows/`** (2026-11-22) → `specs/` is now for feature specs, like in other modules.
- **2026-12-05 · Supersedes: "Flows moved from specs/ to flows/"** → feature specs no longer live in module folders: every module's specs are in the root `specs/<module>/` with one index `specs/README.md` (written by the spec-creator agent) → NEVER recreate `e2e/specs/`; put an e2e feature spec in `specs/e2e/M<N>-<feature>.md`. _(evidence: specs/README.md, .claude/hooks/agent-guard.py `SPEC_FILE`)_

## Tool & Library Notes
- **2026-12-17 · agent-browser tab buttons and --name substring matches** → editor tabs are role=button (not tab) and `find role button --name CI` also matches "Add to CI"/"CI Runs" → ALWAYS add `--exact` for short accessible names. _(evidence: e2e/flows/11-export-to-ci.flow.json)_

## Recurring Errors & Fixes
- **Flows 02/04/05 fail against a normal dev DB** → they follow the redirect to the *first* repo and assume only the seeded one exists → use `./scripts/e2e.sh` (hermetic stack).
- **2026-12-17 · ./scripts/e2e.sh collides with another worktree's hermetic stack** → the fixed ports :3100/:3101/:5433 were held by a parallel session, so web and API failed with EADDRINUSE and 10 of 11 flows hit the other stack → ALWAYS pass free E2E_WEB_PORT/E2E_API_PORT/E2E_PG_PORT and a unique E2E_PG_CONTAINER when other worktrees may run e2e, and raise E2E_STEP_TIMEOUT on a loaded machine (first-compile waits time out). _(evidence: scripts/e2e.sh env knobs, e2e/run.ts E2E_STEP_TIMEOUT)_

## Session Notes

## Open Questions
