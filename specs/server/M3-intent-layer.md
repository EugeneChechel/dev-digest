# Spec: Intent layer (server)
Spec ID: SPEC-06
Status: implemented
Supersedes: —
Milestone: M3 · Related: SPEC-07 ([specs/client/M3-intent-layer.md](../client/M3-intent-layer.md)) · Design: `screen_pr_detail.jsx` → `IntentBlock`

## Problem and user
Reviewer agents see the diff but not what the PR is meant to do, so they can't
judge scope or risk. Before a review, the server derives the PR's **intent**
(motivation + scope + risk areas) from the title, description, linked tickets and
linked plans/specs, or, with no description, from the code changes, using a
separate **cheap** model chosen in Settings. The intent goes into every agent's
review prompt as untrusted data and is shown on the PR page with an honest
confidence level and the sources used.

## Goals / Non-goals
**Goals**
- G-1 Derive intent once per review round, cached by head SHA, with sources and a confidence ceiling.
- G-2 Pass the intent into review prompts as an untrusted block; never fail a review because of intent.
- G-3 Expose `GET` / `POST /pulls/:id/intent`.

**Non-goals**
- NG-1 Blast Radius and the full PR Brief (M4/M5).
- NG-2 Jira / Linear content fetch; cross-repo tickets; timeline cross-references.
- NG-3 PR-added plan files that are not linked.
- NG-4 Intent history per SHA; a per-agent intent toggle; intent in the CI runner (M6).

## User stories
- US-1 As a reviewer agent, I want the PR's intent in my prompt, so that findings judge the change against its purpose. (→ AC-13, AC-14)
- US-2 As a reviewer, I want to know how sure the intent is and where it came from, so that I can trust it appropriately. (→ AC-7 – AC-11)
- US-3 As a workspace owner, I want intent to be cheap and cached, so that reviews don't cost more than needed. (→ AC-1 – AC-3, AC-16)

## Acceptance criteria (EARS)
### Model and cache
- [ ] AC-1 The settings shall default `review_intent` to `openai/gpt-4.1-mini`, and WHERE a Settings override exists, the intent call shall use it.
- [ ] AC-2 WHEN a second review round runs on the same head SHA, provider, model and prompt version, the server shall reuse the stored intent with no intent model call and `intent_call.status = cached`.
- [ ] AC-3 WHEN the head SHA, model or prompt version changes, the server shall recompute the intent, and until then `GET /pulls/:id/intent` shall report `stale: true`.
- [ ] AC-4 WHEN a client calls `GET /pulls/:id/intent`, the API shall return the stored intent with its `stale` flag, or `{ intent: null }`, and shall never call a model.
- [ ] AC-5 WHEN a client calls `POST /pulls/:id/intent`, the API shall recompute now (force); IF the model call fails, THEN it shall return 502 and keep the stored row.
- [ ] AC-6 IF a client calls GET or POST on another workspace's PR, THEN the API shall return 404.

### Sources and confidence
- [ ] AC-7 WHEN the description links a same-repo plan or doc, the server shall fetch it at the PR head SHA (then the URL's own ref) through the Contents API, record source `doc` `used`, and allow confidence `high`.
- [ ] AC-8 IF a doc link points to another host or repo, contains `..` or has an extension outside Reference table 2, THEN the server shall not fetch it and shall record the source as `skipped` with a reason; IF a doc is not found, THEN `unreachable`.
- [ ] AC-9 WHEN the PR has an empty description, no ticket and no doc, the server shall set `inferred = true`, `confidence = low`, and start the intent with "Inferred from code changes:".
- [ ] AC-10 WHEN the title or description contains a Jira / Linear key or URL, the server shall record an `external_ticket` source with status `referenced` and "content unknown", and shall not fetch it.
- [ ] AC-11 The server shall cap confidence by sources per Reference table 3; the model may only lower it.
- [ ] AC-12 The server shall collect at most 3 same-repo tickets per Reference table 1 and ignore references inside code blocks, inline code, quotes and HTML comments.

### Run integration and security
- [ ] AC-13 The intent prompt shall contain PR text, tickets and docs only inside `<untrusted>` blocks under `INJECTION_GUARD`, and the review prompt shall carry the intent inside `<untrusted source="pr-intent">`.
- [ ] AC-14 IF the intent model fails during a review, THEN the run shall finish with status `done`, `intent_call.status = failed`, no `## PR intent` section, and a log line saying so.
- [ ] AC-15 WHEN a review round runs, each run's trace shall carry `intent_call`, a `derive_intent` tool call and `prompt_assembly.intent`.
- [ ] AC-16 WHEN the intent was computed in a round, the server shall add its tokens and cost to the round's first run only.

### Reference
Table 1 — tickets (max 3, same repo): GraphQL closing issues and closing keywords (`closes #12`, `fixes owner/repo#12`) → `closing_issue`; bare `#N` / issue URLs → `linked_issue`; issue number in the branch → `branch_issue`.

Table 2 — docs (max 3): same-repo `github.com/<o>/<r>/blob/<ref>/<path>`, `raw.githubusercontent.com/<o>/<r>/<ref>/<path>` and relative markdown links with a text extension (`.md .mdx .markdown .txt .rst .adoc`).

Table 3 — confidence ceiling: `high` = a used closing issue or doc; `medium` = a used linked/branch issue or a substantive description (≥ 80 chars); else `low`.

Fallback inputs (no description): commit subjects, branch name, changed files, changed symbols (repo-intel, best effort) and a capped diff excerpt.

## Edge cases
- EC-1 Same SHA and model → cached (→ AC-2).
- EC-2 New SHA → stale until recomputed (→ AC-3).
- EC-3 Model failure on derive → 502, stored row kept (→ AC-5); during review → review still runs (→ AC-14).
- EC-4 Link to another repo or with `..` → skipped (→ AC-8).
- EC-5 Empty PR text → inferred, low (→ AC-9).
- EC-6 Jira key → referenced, never fetched (→ AC-10).
- EC-7 `#12` inside a code block → ignored (→ AC-12).
- EC-8 Multiple agents in a round → intent cost counted once (→ AC-16).

## Non-functional requirements
- NFR-1 cost — One cheap-model call per round at most; zero on cache hit (→ AC-2).
- NFR-2 security — The intent model has no tools; its output is Zod-validated and capped.
- NFR-3 observability — Trace and log record intent status, model and cost (→ AC-14, AC-15).
- NFR-4 testing — Hermetic: mock LLM and GitHub.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| PR title, description, branch, commits | `pull_requests` / GitHub sync | GitHub | — |
| Closing issues | `GitHubClient.listClosingIssueNumbers` (GraphQL `closingIssuesReferences`) | GitHub | new port method |
| Linked docs | `GitHubClient.getFileAtRef` (Contents API, raw) | GitHub at head SHA | new port method |
| Changed symbols | repo-intel | index | best effort |
| Stored intent | `pr_intent` (PK `pr_id`), migration `0011_*` adds `head_sha`, `provider`, `model`, `prompt_version`, `risk_areas`, `confidence`, `inferred`, `sources`, `warnings`, `tokens_in`, `tokens_out`, `cost_usd`, `duration_ms`, `computed_at` | server DB | one current row per PR |

Module interaction: onion module `src/modules/intent/` owns `pr_intent` (source
gathering, reference parsing, cache, routes). reviewer-core provides `deriveIntent`
(prompt, structured call, caps, confidence ceiling) and the `## PR intent` slot in
`assemblePrompt`. `reviews/run-executor` derives or reuses the intent once per
round after the diff loads. Contracts in `@devdigest/shared` (both copies):
`brief.ts` (`IntentConfidence`, `IntentSourceKind`, `IntentSourceStatus`,
`IntentSource`, `IntentRiskKind`, `IntentRiskArea`, `IntentDraft`), `review-api.ts`
(`PrIntentRecord`, `PrIntentResponse`), `trace.ts` (`RunIntentCall`,
`RunTrace.intent_call`, `PromptAssembly.intent`), `adapters.ts` (`RepoFileContent`,
new `GitHubClient` methods). The client (SPEC-07) reads `GET` and calls `POST`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| PR title, description, branch, commits | Written by the PR author | `wrapUntrusted()` under `INJECTION_GUARD`, Unicode-normalized, HTML comments stripped, length-capped | AC-13 |
| Ticket and doc contents | Third-party text | Same as above; same-repo only; text extensions only | AC-8, AC-13 |
| Intent model output | LLM output | Zod-validated and capped; in the review prompt again an untrusted block, never an instruction | AC-13 |

## Open questions
—
