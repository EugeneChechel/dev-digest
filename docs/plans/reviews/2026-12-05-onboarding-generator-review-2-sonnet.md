# Plan review 2 (cross-model, claude-sonnet-5-5) — 2026-12-05-onboarding-generator

> Verified from the run transcript: reviewer model claude-sonnet-5-5; planner model claude-opus-5-5. Findings S-1…S-9 applied in plan section 0.

## Cross-model review (Sonnet 5.5) of `docs/plans/2026-12-05-onboarding-generator.md` (revised)

**Verdict: APPROVE WITH CHANGES.** The revision fixes all of X-1…X-15. I found no blockers and no new majors. I found only minor gaps (S-1…S-9), all cheap to fix before the implementer starts. I checked the plan's claims about existing code. They hold, except for the wording/syntax slips listed below.

### 0. Earlier findings X-1…X-15

| ID | Status | Evidence |
|---|---|---|
| X-1 | FIXED | Step 5 passes per-request `{maxRetries, timeout, signal}` to `create()` and also `withRetry({retries})`. The typings allow this: `server/node_modules/openai/core.d.ts:211-215` and `@anthropic-ai/sdk/core.d.ts:199-203` have `maxRetries` and `signal`. The SDK client default (`maxRetries` 2) is overridden per request. `openai.ts:52` and `anthropic.ts:46` build the clients with no options today, so the plan's change is needed and sufficient. `withRetry` takes `retries ?? 3`, so `retries: 0` really gives 0 (`resilience.ts`). |
| X-2 | FIXED | T6 (OpenRouter, in reviewer-core) and T7 (OpenAI/Anthropic) run against a local HTTP stub with 500/429/slow/invalid-JSON cases and assert exactly 1 request. `OpenRouterProvider` already accepts `baseURL` (`openrouter.ts:45`). The `{ baseURL }` seam is added to the other two constructors. Two caveats are S-5 and S-6. |
| X-3 | FIXED | Step 13 checks the claim at job start and again right before the call. The model timeout is `min(60 s, claim_start+120 s−now−2 s)`, with a minimum window. `JobRunner` runs on a single PQueue (`jobs.ts:41`), so late starts are real. A handler that never throws is never retried: `defaultIsRetryable` is false for errors with no status. |
| X-4 | FIXED | Reads only names present in `walk.rootFiles`, plus a realpath basename `.env` guard. `walk.ts:88` skips symlinks, so the guard is defence in depth (see S-5). `contained-read.ts:24-31` confirms the original risk. |
| X-5 | FIXED | OpenRouter passes per-request options only when `transportRetries !== undefined`. Intent's 90 s client default is untouched. |
| X-6 | FIXED | The snapshot uses `repository.tryGetIndexState` (`repository.ts:207`). `service.ts:187-202` shows `getIndexState` synthesises `degraded/no_data`. T5 has the explicit no-row case. |
| X-7 | FIXED | The single `info` log is written in a `finally` block. `discarded` is now in the spec (S15 AC-74, AC-75, and the outcome table at spec lines 263-267). |
| X-8 | FIXED | If `enqueue` fails after a claim, the plan runs `finish(failed)`, logs `discarded`, and rethrows. T5 covers it. |
| X-9 | FIXED | `_` or no active repo shows pickRepo with the query disabled. Any other id runs the query and 404 shows notFound. `useRepoNotFound` is not used (`repo-context.tsx:69-72`). |
| X-10 | PARTIAL | The number is no longer hard-coded and R-11 covers ordering. But the new check text is self-contradictory (S-1). |
| X-11 | FIXED | Spec R1 changed AC-58, and T15 plus the CLAUDE.md exception are planned. Small leftovers are in S-2. |
| X-12 | FIXED | The two-POST test uses `MockLLMProvider.gate`, and p95 is only logged. |
| X-13 | FIXED | Children are nested under `OnboardingTourView/_components/`. |
| X-14 | FIXED | The contract carries structured `reason` objects and the client renders them via ICU in the `onboarding` namespace. This matches S16 AC-61 and decision 06. Note: S15 AC-36's example text ("declares 3 endpoints…") is now only data, not text. The user approved this, so no action. |
| X-15 | FIXED | Documented in R-12 and the ADR. This follows the user's decision (a `/models` price-book lookup is not a completion request). `container.ts:313-316` shows the price-book path. |

### Hard requirements, checked against code
- **≤1 provider request.**
  - Covered on the OpenRouter, OpenAI and Anthropic paths, including the repair loop (`maxRetries: 0`).
  - `JobRunner` retries are impossible because the handler never throws.
  - Late jobs are covered by the two claim checks.
  - `withTimeout` plus `AbortController` cancels the SDK request.
  - The transport tests are real HTTP tests, so they do prove the count.
- **Reading path from rank only.** The facade returns rank DESC/path ASC, `selectReadingPath` re-sorts, and `mergeModelText` only matches by path.
- **Facade only.** The plan adds `getTourSnapshot` and I-1 forbids direct imports.
- **Untrusted wrapping.** `wrapUntrusted` and `INJECTION_GUARD` are used; `INJECTION_GUARD` is exported at `reviewer-core/src/prompt.ts:17`.
- **`.env`.** Allowlist ∩ `rootFiles` plus the realpath guard.
- **Both shared copies.** Same `diff` checks in steps 1 and 3. The baseline is 147 diff lines; I re-ran `diff -r | wc -l` and got 147. The client may only use `import type` from shared, and A-7 defines the runtime constants locally, as `client/src/lib/feature-models.ts` requires.

### New findings

| ID | Sev | Step | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| S-1 | minor | 6 | The check says the migration must contain `ALTER TABLE "onboarding"` "without `DROP`". Making `json` nullable generates `ALTER COLUMN "json" DROP NOT NULL`, so a literal grep fails. | `schema/context.ts:120-124` (`json` is `.notNull()`) | Reword to "no `DROP TABLE` / `DROP COLUMN`" (`DROP NOT NULL` is allowed). |
| S-2 | minor | T15, Docs | (a) The plan writes `find role button "onboarding tour"`, but the real flow syntax is `["find","role","button","click","--name","…"]` (`e2e/flows/04-*.json:10`). Whether `--name` matches a substring is unverified (Q-1/R-13). (b) The "read-only seeded data" rule lives in `e2e/CLAUDE.md:21`. The plan's Docs row updates only the e2e README. (c) The seed has no index (grep found nothing for `repo_index_state` in the seed). That matches AC-58, but the flow depends on this. | `e2e/CLAUDE.md:19-22` | Use the real `cmd` syntax. Add `e2e/CLAUDE.md` to the Docs row. Have the test-writer confirm exact vs substring `--name` matching, or make the accessible name identical for both buttons. |
| S-3 | minor | 15, 20 | S16 AC-11 ("Uses one model call (<model>)") needs the `onboarding` feature model from workspace settings. No step names the source. `useSettings` (`lib/hooks/core.ts:23`) and `lib/feature-models.ts` (default fallback) exist. The AC is mapped but not delivered by any step text. | S16 AC-11 | Add to step 20: model = `useSettings().feature_models.onboarding` ?? the `FEATURE_MODELS` default. Add to T12. |
| S-4 | minor | T8 | S15 AC-11 and AC-12 are `verify: it`. T2 is a unit test with a stub repo. T8's scenario list has no case for repo facts persisting across a restart, or being replaced on re-index/Resync. It only has `repo_facts_missing → Resync`. | S15 AC-11, AC-12 | Add a T8 scenario with a real DB: index twice, assert the facts row is replaced and survives a rebuilt app. |
| S-5 | minor | T2 | (a) "spy on fs" is hard on ESM named imports. Use `vi.mock('node:fs/promises', passthrough)` or inject the reader. (b) A symlinked `.env.example` never reaches `rootFiles` because the walk skips symlinks. The test only proves the walk behaviour, not the realpath guard. | `walk.ts:88` | Add a unit test that feeds `rootFiles` a name backed by a symlink to `.env` on disk, so the realpath guard is hit directly. |
| S-6 | minor | T6 | T6 says "with `transportRetries: 0`" gives 1 request for invalid JSON. The OpenRouter repair loop also needs `maxRetries: 0`; the default is 2, so there would be up to 3 requests. | `openrouter.ts:78` (`req.maxRetries ?? 2`) and the loop at line 82 | State in T6/T7 that requests set `maxRetries: 0` and `transportRetries: 0`. Optionally add a default-`maxRetries` case showing repair does re-request. |
| S-7 | minor | 9 | Adding `getTourSnapshot` to the `RepoIntel` interface breaks the typed stubs `test/conventions.it.test.ts:20` (`fakeIntel(): RepoIntel`) and `blast.it.test.ts:48` at the type level. Typecheck skips `server/test`, so it only shows up in an IDE. Also, the interface already has `getTopFilesByRank` and `getCriticalPaths` (`types.ts:170-177`, marked "onboarding"); the plan doesn't say why they aren't reused. | `repo-intel/types.ts:141-177` | Add a line to step 9 or the ADR: why a new method; update the stubs (or make the method optional in test overrides). |
| S-8 | minor | 20 | Missing details for the implementer. (a) `AppShell` and breadcrumb: other Views wrap `<AppShell crumb=…>` themselves (`AgentsListView.tsx:28`). (b) The source of `full_name` for the header and `githubBlobUrl` while the repo list is loading. | `AgentsListView.tsx:28,96`; `repo-context.tsx` | Add "View wraps AppShell" and "header and Open links wait for `activeRepo`" to step 20. |
| S-9 | minor | 8 | `readContainedFile` has a 2 MB cap, so a README over 2 MB gives no excerpt. AC-8 says "at most the first 4,096 bytes", so this is legal. Worth a single-line note so that `readmeExcerpt` accepts `null`. | `contained-read.ts:5,28` | Document it. |

I did not find any problem with the claim, finish or timeout design (concurrency), the migration safety, or the onion and FUA placement. The two claim checks are slightly redundant but harmless. The unit steps are ordered correctly (step 12 depends on 4 and 11; client steps depend on 1 and 14).

### AC coverage
- **S15 AC-1…76 and S16 AC-1…63:** every AC maps to ≥1 step and ≥1 test in the matrix. I found no missing AC.
- **R1 ACs:** the matrix covers S15 AC-61 and AC-76 (step 11, T3/T5), AC-74 and AC-75 (step 13, T5/T8), S16 AC-12 and AC-63 (steps 18 and 20, T12), and AC-58 (step 20, T15).
- **Nominal coverage (see S-3 and S-4):**
  - S16 AC-11 has no delivering step.
  - S15 AC-11 and AC-12 have no real-DB scenario.
  - S16 AC-6 and AC-58 depend on S-2 (the e2e locator).
- Everything above is verified against the code. The only unverified point is S-2's substring matching of `--name`, which the plan already flags as Q-1.

### Critical Files for Implementation
- /Users/gene/Sites/ai/neo/dev-digest/server/src/adapters/llm/openai.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/adapters/llm/anthropic.ts
- /Users/gene/Sites/ai/neo/dev-digest/reviewer-core/src/llm/openrouter.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/modules/repo-intel/pipeline/walk.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/modules/repo-intel/service.ts
