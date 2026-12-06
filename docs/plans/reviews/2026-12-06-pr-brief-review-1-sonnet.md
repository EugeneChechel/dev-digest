# Plan review 1 (cross-model, claude-sonnet-5-5) — 2026-12-06-pr-brief

> Verified from the run transcript: reviewer model claude-sonnet-5-5; planner model claude-opus-5-5. Findings Y-1…Y-14 applied in plan section 0 (Y-6 partly, per spec; Y-11 closed by P-8).

**Reviewer model: Claude Sonnet 5.5 (claude-sonnet-5-5), a cross-model review of a plan written by Claude Opus.** Read-only. I read the plan, SPEC-17 and SPEC-18, and checked the code the plan names. I did not run tests or typecheck.

## Verdict: APPROVE WITH CHANGES
The plan is sound and matches the code in nearly every place I checked. There are no blockers, but three majors should be fixed before `/run-plan`: the step 5/6 order, the unstable `focus` object, and the seed patch plus e2e. The other points are minor.

### What I verified as correct
- **Files and functions exist as named:**
  - `intent/domain/refs.ts` exports `stripNonProse(text)` and `extractClosingRefs(prose, repo)`.
  - `smart-diff/helpers.ts` exports `classifyFile`.
  - `container.intent.getForPull` and `container.blast.forPull` exist and return the shapes the plan assumes.
  - `pulls.persistedDetail` returns `{detail, repo}`, and `detail` has `head_sha`.
  - `PrFile` is `{path, additions, deletions, patch?}` with no status column, so the plan's A-1 assumption is right.
  - The `pr_brief` table is `(pr_id PK, FK cascade, json)`, so no migration is needed.
  - `sanitizeUntrusted`, `wrapUntrusted` and `INJECTION_GUARD` are exported by reviewer-core.
  - `GitHubClient` has `getIssue` and `listClosingIssueNumbers`.
  - `container.github()` throws `ConfigError`, and `container.llm()` throws `ConfigError` when the key is missing.
- **"Exactly one provider request" holds on every path.**
  - The openai, anthropic and openrouter adapters all honour `maxRetries: 0` and `transportRetries: 0`.
  - When `transportRetries` is not passed, `timeoutMs` alone also pins the SDK to 0 retries.
  - With `maxRetries: 0` the reprompt loop runs once, and an invalid output throws `StructuredOutputError` with no second request.
  - A missing key throws before any request, so `llm_calls` is 0 in that case.
- **No hunk bodies reach the model.** `newSideRanges` reads only lines starting with `@@`, and body lines always start with `+`, `-` or space, so a body line cannot be mistaken for a header.
- **Single-flight has no race.** The check-and-add on the `Set` is synchronous after `await persistedDetail`, and `brief_no_files` is checked before it.
- **Disconnect is handled.** The Fastify request signal is not used, so the generation finishes after the client leaves.
- **The 429 is detectable on the client.** The rate-limit plugin falls through to `e.statusCode`, and `ApiError.status` is available there.
- **Client wiring matches.**
  - `page.tsx` `setParam` uses `router.replace`, so a push for the deep link (A-11) is correct.
  - `SmartDiffGroup` has `useState(group.defaultOpen)`.
  - `FileCard` auto-expands up to `AUTO_EXPAND_MAX_LINES = 200`.
  - `parsePatch` already yields `newNo` for add and context lines.
  - `/settings` exists.
- **Lessons from the Onboarding Generator are applied:** the SDK timeout is pinned together with retries, the model call is made once, the log is written in `finally`, and the generator version is a constant. P-1 to P-6, P-8 and P-9 are reasonable. A-1 to A-13 are sound except where noted below.

### Findings
| ID | Severity | Plan section / step | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| Y-1 | major | Steps 5 and 6 order | Step 5 wires `new BriefService(...)` into `container.ts` and registers the plugin in `modules/index.ts`, but `service.ts` and `routes.ts` are created only in step 6. The step 5 check (`check.sh server fast ... container.ts`) cannot typecheck. The scaffold script `new-module.mjs` also generates all module files plus both wirings at once. | Plan steps 5 and 6; `.claude/skills/onion-architecture/scripts/new-module.mjs` header | Move the container getter and plugin registration into step 6, or merge steps 5 and 6. Say explicitly that the scaffold's generated `service.ts`, `routes.ts` and `repository.ts` are overwritten, not kept. |
| Y-2 | major | Step 11, `page.tsx` (`focus={parseDiffDeepLink(search)}`) | `parseDiffDeepLink` returns a new object on every render. If the effects that expand, scroll and focus depend on that object, they re-fire on every render. That steals focus and re-scrolls while the user types in comment composers. The `file` and `line` params also stay in the URL when the user switches tabs and back (A-11), so the scroll repeats. | `page.tsx:28` and `:60-68` (`useSearchParams`, `setParam`) | Memoize on `search.toString()` and key the effects on primitive `file` and `line`. Add a "handled once per URL" ref, and clear `file` and `line` when the tab changes. Add this to T11. |
| Y-3 | major | Step 7 and T13 | Today no seeded `pr_files` row has a patch. Adding one to `src/config.ts` changes how the seeded CRITICAL finding at line 12 renders: it moves from "off patch" to anchored on a line. Flow 05 and other seed-based flows or tests could be affected. The example hunk is also wrong: `-8,3 +8,7` has 3 old lines, but "2 context before and after" is 4 context lines. | `server/src/db/seed.ts:129` (patch missing) and `:156-162` (finding at line 12); e2e flow 05 | Write a consistent hunk, for example `@@ -8,3 +8,7 @@` with 3 context lines and 4 added, and state which line is added. Grep `server/test` and `e2e/flows` for config.ts and off-patch assumptions. Run the whole e2e suite and the server integration tests after the change. |
| Y-4 | minor | Section 2 (S17 AC-35) / A-13; step 3 | Cutting to 6 and 8 before grounding means valid items can be pushed out by invalid ones that come earlier. The spec says "keep the first 6 and the first 8 and count the rest as dropped", which can be read either way. Cutting first is the literal reading and is acceptable. However `dropped` then mixes "over the cap" with "ungrounded", and the client shows "N items removed: not in this PR." | `specs/server/M5-pr-brief.md` AC-35, AC-32; `specs/client/M5-pr-brief.md` AC-29 | Keep A-13 but make the prompt say "at most 6 and 8". Note in the unit test that over-cap items count in `dropped`. Alternatively ground first, then cap, which is better for users. |
| Y-5 | minor | Step 4 / step 2 constants | The output limits can exceed `MAX_OUTPUT_TOKENS` 1,500: 600 + 6×(200+600) + 8×200 characters is about 7,000 characters, roughly 1,700 tokens or more. A long-but-valid answer would be cut by the provider and fail as `brief_model_output_invalid`. | `specs/server/M5-pr-brief.md` "Model output limits" and AC-49 | Tell the prompt to be concise (explanations at most 2 sentences). Add a manual demo check. Do not raise the 1,500 cap. |
| Y-6 | minor | Step 4 `fitBriefInput` | Message-framing overhead is not counted, only the text. The cut order does not cover `title`, `intent` or the instructions. The worst-case sum of caps is about 7,600 plus instructions, so after every cut the total could still be over 8,000. | Spec "Input budget" table | Add a unit test with maximal inputs asserting the total is at most 8,000 after all cuts. Define what happens if it is still over (cut `intent` last, then fail). |
| Y-7 | minor | Step 6, order of `no_api_key` | The key check happens after input assembly, which may include a GitHub issue fetch. That is wasted work, and the log still reads `outcome: failed`. Spec AC-42 only needs 0 model calls. | Step 6 items 4 and 5 | Call `deps.llm(provider)` right after `resolveModel`, before assembly. Keep `llm_calls = 0`. |
| Y-8 | minor | Section 1 DoD, `(P1) ... S18 AC-37, AC-38 → кроки 7, 9` | Step 7 is the seed, not i18n. It should read steps 9 and 10. The DoD row says P3 for AC-37 and AC-38 while A-10 puts them in P1. | Plan section 1, A-10 | Fix the references. |
| Y-9 | minor | Section 1 DoD / S18 AC-40, AC-41 | The a11y criteria AC-40 and AC-41 are labelled P1 in the spec but depend on step 12, which is P3 and droppable. R-6 already notes this. | R-6 | Keep R-6, and add a line to the PR description. The plan-verifier report must show these as PARTIAL, not FAIL, if part D is dropped. |
| Y-10 | minor | T13 / Q-1 | S18 AC-25 (Back to Overview) is verified only by e2e. The Q-1 fallback (drop the deep link e2e) would leave AC-25 and AC-21 with no proof. | `specs/client/M5-pr-brief.md` AC-25 | Add a unit test: assert `router.push` is called and `replace` is not. Flag this in T9 or T11. |
| Y-11 | minor | A-3, P-8, S17 AC-62 | The default rate-limit key is the IP, but the spec says "per workspace". The mismatch is flagged and the single-user setup makes it harmless. | `server/src/app.ts:111` | Accept as written, or add a `keyGenerator` using workspace id (one line). |
| Y-12 | minor | Step 5 FK handling | The check is `err.code ?? err.cause?.code === '23503'`. It is right to expect wrapping. Add a T5 or T6 case where the PR is deleted between `persistedDetail` and `save`. | R-3 | The T6 deleted-PR case is already mentioned. Keep it and cover it in the service unit test with a store fake that returns false. |
| Y-13 | minor | Step 2 `blastInput` vs `forPull` | `forPull` logs at info level on every call (R-4 notes this). Also if the repo has no files, it returns `EMPTY_INDEX_VIEW` and `degraded` is possibly `no_data`. Neither breaks AC-45. | `server/src/modules/blast/service.ts:29-50` | No change. Add one unit case for each `degraded` reason. |
| Y-14 | minor | Section 6 `PrBrief` extension | `PrBrief` gains optional fields (AC-43), but nothing returns `PrBrief`. All traffic uses `PrBriefRecord`. That is spec-compliant, but a dead extension. | `contracts/brief.ts` `PrBrief` | Keep for AC-43, and say in a comment that the route type is `PrBriefRecord`. |

### Coverage check
Every AC of both specs maps to a step and a test. The exceptions are the gaps recorded in Y-8 (wrong step reference), Y-9 (P3-dependent a11y) and Y-10 (AC-25 with no fallback). Every step cites AC, except step 7, which cites S18 AC-21 and NFR-6 for the seed.

Single-flight 409, disconnect, the 8,000-token budget, grounding of paths and lines, and the log outcome rule (A-5: `no_api_key`, 502 and `discarded` are logged, 409 and 422 are not) all match the spec Reference ("per POST that reaches input assembly").

### Ordering and the deadline
The A/B/C/D split is sound: P1 first, and part D (steps 12–14) is droppable. The client steps 8–11 depend only on step 1, so part C could run in parallel with part B if time is short. After Y-1 is fixed, keep steps 1–6 as the critical path. Steps 7 and 9 are independent and cheap.

### Assumptions A-1 to A-13
All are reasonable. A-2 (closing refs only), A-8 (any GitHub failure means `github_unavailable`) and A-13 need the notes in Y-4. A-11 needs the guard in Y-2.

### Cross-model review note (for the PR description)
Cross-model review by Claude Sonnet 5.5 of a plan written by Claude Opus. I checked all files, functions and paths the plan names against the code, and traced "exactly one provider request" through the openai, anthropic and openrouter adapters. All three pin SDK and transport retries, so the guarantee holds on every path. Verdict: approve with changes. Three majors: step 5 wires the service and routes before they exist (step 6); the deep-link `focus` object is unstable, so scroll and focus effects can re-fire; and the seed patch is inconsistent and can change the existing seed finding and e2e flows. Eleven minors, mainly the output-token headroom, the order of the API-key check, and a wrong step reference in the DoD.
