# Plan review 1 — 2026-12-05-onboarding-generator

> Requested on Fable 5.2; the run actually executed on **claude-opus-5-5** (same model as the planner), so it is **not** a cross-model review. Kept as a same-model review; the cross-model review is review 2 (Sonnet 5.5).

## Cross-model review: `docs/plans/2026-12-05-onboarding-generator.md` (SPEC-15 / SPEC-16)

**Verdict: REVISE.** The revision is small and targeted; the plan needs no structural rework. One finding is a blocker (X-1): it breaks the hard requirement of at most one provider request per generation for the OpenAI and Anthropic providers. The fix is a few lines in step 5 and a stronger test. The rest of the plan is sound, and most of its statements about the existing code check out.

### Findings

| ID | Sev | Plan § / step | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| X-1 | **blocker** | P-1, step 5, I-3, R-9 | Step 5 only passes `transportRetries` to `withRetry`. The OpenAI and Anthropic SDK clients are built with their default `maxRetries = 2`, and those retries still happen inside each `create()` call. So `transportRetries: 0` still allows up to 3 HTTP requests per generation on these paths. Also, `withTimeout` does not cancel the SDK request: after it rejects, the SDK keeps retrying in the background. I-3 says "providers respect transportRetries", which is not true after step 5 as written. | `server/src/adapters/llm/openai.ts:52` `new OpenAI({ apiKey })`; `anthropic.ts:46` `new Anthropic({ apiKey })`; `server/node_modules/openai/core.js:138` and `@anthropic-ai/sdk/core.js:134` (`maxRetries = 2`, timeout 600000) | In both adapters, pass per-request options as the second argument of `create(...)`: `{ maxRetries: req.transportRetries, timeout: req.timeoutMs }`, plus an `AbortSignal` if possible. Do this in addition to `withRetry({retries})`. Both SDKs support these per-request options (`openai/core.d.ts:211-213`, `@anthropic-ai/sdk/core.d.ts:199-201`). Close Q-3 / R-1 as verified. |
| X-2 | major | §9 T5/T6, R-9, NFR-8 | The test that should prove "exactly one request" counts calls at the port level (`MockLLMProvider.calls`). That shows the service calls the provider once. It cannot show the real providers send one HTTP request, and that is exactly where X-1 hides. R-9 accepts that OpenAI and Anthropic get no test. | `server/src/adapters/mocks.ts` `completeStructured` | Add a hermetic transport test for each provider (OpenRouter, OpenAI, Anthropic). Use a local HTTP stub, or the SDK `fetch` / `baseURL` options, that returns 500, 429, a slow response and invalid JSON. Assert exactly 1 request. The SDKs accept a `fetch` option, so the constructor is not an obstacle. |
| X-3 | major | step 13 `runGeneration`, R-3, P-8 | Nothing re-checks the claim before the model call. The job may wait in the shared JobRunner queue (concurrency 3, shared with indexing) for more than 120 s. It then still calls the model, and `finish` throws the result away, so money is spent for nothing. Worse: if the user POSTs after the timeout, a new claim starts a second job. Both can then call the model for the same repo, which breaks NFR-9 (at most one generation per repo) in practice. | `server/src/platform/jobs.ts` (one PQueue for all kinds, timeout measured from job start, not from the claim) | At the start of `runGeneration` (and again right before `completeStructured`), re-read the row. If `generation_id` does not match or the generation is older than 120 s, end with 0 calls and `outcome: 'discarded'`. Add a T5/T8 case: a job that starts late makes 0 provider calls. |
| X-4 | major | step 8, T2, S15 AC-5 | `readContainedFile` follows symlinks that stay inside the clone. A committed `.env.example -> .env` (or a README symlinked to `.env`) would read a file named `.env`, which AC-5 forbids. The plan says the allowlist is "first found", but does not say how a file counts as found. | `server/src/platform/contained-read.ts:24-31` (realpath, then read); `walk.ts` skips symlinks | Read only names present in `walk.rootFiles` (regular files, symlinks already skipped). Additionally reject any file whose realpath basename is `.env`. Add a symlink case to T2. |
| X-5 | minor | step 4 | Step 4 passes `{ timeout: req.timeoutMs }` per request whenever `timeoutMs` is set. That silently shortens the timeout of existing OpenRouter callers: intent sends `timeoutMs: 30_000`, which the provider ignores today, so its 90 s client default applies. The plan's "everything else unchanged" is wrong. | `reviewer-core/src/intent/derive.ts:76`; `server/src/modules/intent/constants.ts:24`; `openrouter.ts:51-56` | Either pass the timeout only when `transportRetries` is set, or document the intent behaviour change in R-2 and run the intent tests. |
| X-6 | minor | step 9 / step 13 `getTour` | `RepoIntel.getIndexState` never returns null. With no index row it builds a fake `degraded` / `no_data` state (`lastIndexedSha ''`). If the snapshot used it, AC-58 (`no_index`) would turn into `index_failed` (AC-59). The plan says `state:null` but does not name the source. | `repo-intel/service.ts:187-202` | Say explicitly that `getTourSnapshot` uses `repo.tryGetIndexState`. Add a T5 case: no row gives `no_index`, not `index_failed`. |
| X-7 | minor | step 13 log | On an unexpected exception the plan logs only `log.warn`. AC-74 needs exactly one `info` entry `onboarding: generated` for every generation that ends. The plan also adds `outcome: 'discarded'`, which the spec does not define (Q-5). | S15 AC-74, Reference "Generation log fields" | Write the single `info` line in a `finally` block. Get Q-5 into the spec before implementation, or log `kept_previous` / `stored` plus a separate field. |
| X-8 | minor | step 13 `startGeneration` | If `jobs.enqueue` throws after a successful claim (for example the jobs-row insert fails), the row stays `generating` and blocks the repo for 120 s. | `jobs.ts` `enqueue` inserts into the DB before scheduling | Wrap it in try/catch: on failure, run `finish(failed, [])` and rethrow. |
| X-9 | minor | step 20, S16 AC-5 / AC-9 | `useRepoNotFound` is true for any `repoId` not in the workspace repo list. That includes deleted and foreign repos, and `_` (what `resolveHref` substitutes when no repo is selected). So the "Repo not found" state (AC-9, EC-3) is practically unreachable. Also, `_` is not a uuid, so the server returns 422 (A-12), which would flash `loadError` unless the query is disabled. | `client/src/lib/repo-context.tsx:69-72`; `client/src/vendor/ui/nav.ts` `resolveHref` | Define the rule precisely. Show pickRepo only when no repo is active or the id is `_`. For an id that is a real uuid but not in the list, run the query and show notFound on 404. Disable the query for `_`. |
| X-10 | minor | §6 DB, step 6 check | The check hard-codes `0012_*`. The approved Project Context plan also changes `db/schema/context.ts` and generates a migration, so whichever plan lands second gets 0013. Both plans also edit the same schema file. | `docs/plans/2026-12-05-project-context.md:108,196` | Check for "exactly one new migration" without a number. Add an R-item about the order against Project Context, like R-5 does for nav. |
| X-11 | minor | §2 S16 AC-58, Q-1, T15 | AC-58 asks for "against the mock model provider". T15 instead uses a skeleton with `no_index` and 0 calls, so the 1-call path is never covered end-to-end. The e2e read-only rule also has to be broken (confirmed: `e2e/CLAUDE.md:21`). | S16 AC-58, NFR-6 | Keep it as a blocking question for T15. Either get a spec change via spec-creator, or plan a test-only provider override. Also make the flow idempotent: on rerun a stored skeleton already exists. |
| X-12 | minor | T8 | "Two parallel POSTs, same `started_at`" can be flaky. The skeleton or mock path can finish between the two POSTs. "GET p95 < 300 ms" on testcontainers is also timing-sensitive. | — | Use a mock provider that blocks on a deferred promise until both POSTs have returned. Treat p95 as a soft or manual check. |
| X-13 | minor | §5, step 18 | FUA-P2: children used only by `OnboardingTourView` (TourSection, OnThisPage, CopyButton…) should sit in `OnboardingTourView/_components/`, not as siblings under `tour/_components/`. | `.claude/skills/frontend-ui-architecture/SKILL.md:60` | Nest them, or say why they are route-level. |
| X-14 | minor | A-5 / R-7 vs S16 AC-61 | Server-built English `reason` strings appear on the page, but AC-61 requires every visible string to come from the `onboarding` / `shell` namespaces. | S16 AC-61 | Either add structured reason data to the contract (kind, counts, rank) and render it through i18n, or get a spec waiver. |
| X-15 | minor (unverified intent) | NFR-4 | On OpenRouter, when `usage.cost` is missing, `estimateCost` calls `priceBook.estimate`, which may start a background `GET /models`. That is a second request to the provider, though not a model call. | `server/src/platform/price-book.ts:34-60`; `container.ts:313-316` | Decide whether "provider request" in the spec covers `/models`. If yes, document it or stop the refresh for this call. |

### Points I checked and found correct

- OpenRouter `maxRetries: opts.maxRetries ?? 2` and the repair loop.
- `withRetry` in the OpenAI and Anthropic adapters.
- JobRunner `retries 2` and concurrency 3; a `TimeoutError` is not retryable, and handlers that never throw do not get retried.
- The 2 MB `readContainedFile` cap.
- `SUPPORTED_EXT` limits what the walk counts.
- The incremental `filesIndexed` inflation and `stats` overwrite.
- The `sha_unchanged` and `no_supported_changes` branches.
- The roots of `getCriticalPaths` are the top-ranked files.
- The existing `onboarding` table: `json` is NOT NULL and nothing writes it.
- The old `Onboarding` contract is used only by `test/contracts.test.ts`.
- The shared copies differ by 147 lines today.
- `INJECTION_GUARD` is not exported from the reviewer-core index today.
- The `Workflow` icon exists, and `gKey` is wired generically from `NAV`.
- The `activeKeyFor` `/onboarding` collision is real.
- The `MermaidDiagram` component uses strict mode and renders null when the diagram is invalid.
- The `Markdown` primitive does not render raw HTML.
- Nothing uses the old `onboarding` messages namespace.
- `new-module.mjs` creates the placeholder test.

### Coverage

**Uncovered AC:** none. All 74 SPEC-15 ACs and all 62 SPEC-16 ACs appear in the matrix with a step and a test. Some are covered only on paper:

- **S16 AC-58:** see X-11; this depends on Q-1.
- **S15 AC-44 / NFR-4:** covered at the port level only, and wrong for OpenAI and Anthropic until X-1 and X-2 are fixed.
- **S15 AC-5:** has a symlink gap (X-4).
- **S16 AC-9:** practically unreachable as designed (X-9).
- **S16 AC-61:** relies on server-built English reason strings (X-14).

### What the plan does well

- It found and fixed several real traps in the existing code: incremental overwrites `stats`; Resync on an unchanged SHA never writes facts; OpenRouter `maxRetries 2`; JobRunner retries a handler that throws; lockfiles larger than 2 MB. Storing facts in their own `repo_facts` table and writing them on every pipeline branch is the right call.
- Concurrency is solid. The claim is one atomic conditional upsert, `finish` only writes if the generation id and start time still match, and the timeout is worked out when GET reads the row. Together these give at most one claim per repo, recovery after a crash or restart, and no late writes, without in-memory locks.
- The model has no say in reading order or selection. Model lines are attached only by path lookup to lists already picked by rank, and the plan lists clear invariants (I-1…I-12) for the reviewers, along with a dedicated `StructuredOutputError` to tell `model_output_invalid` from `model_failed`.

### Critical files for implementation
- /Users/gene/Sites/ai/neo/dev-digest/server/src/adapters/llm/openai.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/adapters/llm/anthropic.ts
- /Users/gene/Sites/ai/neo/dev-digest/reviewer-core/src/llm/openrouter.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/modules/repo-intel/pipeline/incremental.ts
- /Users/gene/Sites/ai/neo/dev-digest/server/src/platform/jobs.ts
