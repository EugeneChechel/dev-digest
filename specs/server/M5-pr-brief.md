# Spec: PR Why + Risk Brief (server)
Spec ID: SPEC-17
Status: implemented
Supersedes: —
Milestone: M5 · Related: SPEC-18 ([specs/client/M5-pr-brief.md](../client/M5-pr-brief.md)), SPEC-06 ([specs/server/M3-intent-layer.md](M3-intent-layer.md)), SPEC-08 ([specs/server/M4-smart-diff.md](M4-smart-diff.md)), SPEC-11 ([specs/server/M4-blast-radius.md](M4-blast-radius.md)), SPEC-13 ([specs/server/M5-project-context.md](M5-project-context.md)) · Design: `screen_pr_detail.jsx` (BriefCard, RiskPillRow), `findings.jsx` (VerdictBanner), artboard "PR Detail · Overview (Brief)"

## Problem and user
A reviewer who opens someone else's PR starts cold: they do not know why the change
exists, what in it is risky, or which file to read first. DevDigest already computes
parts of the answer: the intent of the PR (SPEC-06), the role of each changed file
(SPEC-08) and the blast radius from the repo-intel index (SPEC-11). Nothing combines
them. The `PrBrief` contract in `@devdigest/shared` has no summary and no review focus,
the stored PR brief table is never written, and the `risk_brief` feature model in
Settings has no caller.

With this feature the API builds a PR brief on request: it assembles facts that are
already computed (title, description, file stats with new-side line ranges, intent,
blast radius, linked issue, attached context documents), reports the provenance and
status of each input, and makes exactly one structured model call with the
`risk_brief` feature model. The model returns a short summary (what and why), risk
areas (each tied to a file) and review focus items (`file:line` and why). The API drops
every path and line the PR cannot back, stores the brief with the head SHA it was built
for, serves it on reload without a model call, and marks it stale after new commits.
The model never sees diff code.

```mermaid
flowchart LR
  req[POST brief] --> snap[Input snapshot: PR, files, intent, blast, issue, specs]
  snap --> budget[Status per input + 8,000-token budget]
  budget --> key{API key for risk_brief provider?}
  key -- no --> e400[400 no_api_key, 0 model calls]
  key -- yes --> call[Exactly one structured model call]
  call -- error, timeout, invalid --> e502[502, previous brief kept]
  call -- valid --> ground[Ground paths and lines, drop the rest]
  ground --> store[Store brief with head SHA]
  store --> get[GET: no model call, stale flags]
```

### Task acceptance map
The homework acceptance items this spec owns (process items such as the PR, the video
and the plan review are not product behaviour and are not in the spec):

| Task item | Priority | AC |
|---|---|---|
| After generation: summary (what + why), Risk areas, Review focus | P1 (demo) | AC-3, AC-22, AC-23, AC-24 |
| Without Intent or Blast radius the brief is still generated and states what is missing | P1 (demo) | AC-9 … AC-21 |
| Each risk has a title and a file; each focus item has `file:line` and a reason | P1 (demo) | AC-25, AC-26 |
| No invented paths: files are in the PR or in the blast map | P1 (demo) | AC-27 … AC-35 |
| Reload shows the same brief without regeneration; refresh regenerates | P1 (demo) | AC-1 … AC-8 |
| Exactly one model call, visible in logs | P2 | AC-36, AC-37, AC-44, AC-45, AC-46 |
| Input within the budget; no diff hunk bodies reach the model | P2 | AC-47 … AC-54 |
| Response validated by the contract; `summary` and `review_focus` in both contract copies | P2 | AC-38, AC-39, AC-43 |
| Model from the `risk_brief` setting | P2 | AC-36 |
| Cache bound to the head SHA: stale after a new commit | P2 | AC-5, AC-55 … AC-58 |

## Goals / Non-goals
**Goals**
- G-1 Generate a PR brief (summary, risk areas, review focus) from already-computed facts with exactly one model call of the `risk_brief` feature model, and never send diff code.
- G-2 Report the provenance and status of every input, so a brief built without intent, blast radius, linked issue or specs says so.
- G-3 Ground every path and line of the model output in the PR files or the blast map, and drop the rest.
- G-4 Store the latest PR brief per PR with its head SHA, serve it without a model call and mark it stale after new commits or a generator change.
- G-5 Keep the model input within 8,000 tokens and make every generation's model calls, tokens and cost visible in the response and one log line.

**Non-goals**
- NG-1 Deriving the intent or computing the blast radius inside the brief generation; that would be a second model call or new work. The brief uses what is stored and reports the rest as missing.
- NG-2 Any retry or repair request to the model.
- NG-3 An MCP tool for the PR brief.
- NG-4 Adding the brief cost to the PR cost; the PR cost keeps counting agent runs only.
- NG-5 Brief history: only the latest brief per PR is stored.
- NG-6 Background jobs, SSE or polling for the generation; `POST` is synchronous.
- NG-7 Implementing Project Context; the specs input turns on by itself when SPEC-13 is implemented.
- NG-8 Changing the INTENT card risk chips or SPEC-06/07; both risk lists stay (see Open questions).
- NG-9 Prior PRs in the brief (the L04 history stays in its own block).

## User stories
- US-1 As a reviewer, I want one stored brief per PR that loads on reload and regenerates on request, so that I read it instantly and pay only when I ask. (G-4 → AC-1, AC-3, AC-5, AC-8, AC-59, AC-60, AC-61, AC-62)
- US-2 As a reviewer, I want a short summary of what the PR does and why, so that I know the purpose before I read code. (G-1 → AC-22, AC-23, AC-24)
- US-3 As a reviewer, I want risk areas tied to files and review focus items tied to lines, so that I know where to start. (G-3 → AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-35)
- US-4 As a reviewer, I want the brief to say which facts it lacked and why, so that I can judge how far to trust it. (G-2 → AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-21)
- US-5 As a workspace user, I want exactly one model call of the model I chose, with tokens and cost recorded, so that the brief is cheap and its cost is provable. (G-1, G-5 → AC-36, AC-37, AC-39, AC-40, AC-41, AC-42, AC-44, AC-45, AC-46)
- US-6 As a workspace user, I want the model to get only facts within a fixed budget and never diff code, so that cost is bounded and code stays out of the prompt. (G-1, G-5 → AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-54)
- US-7 As a reviewer, I want to know when the brief no longer matches the PR, so that I regenerate only when needed. (G-4 → AC-55, AC-56, AC-57, AC-58)

## Acceptance criteria (EARS)
Generation state of one PR (the stored brief is kept in every state):

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Generating : POST brief
  Generating --> Generating : POST again (409 brief_generating)
  Generating --> Idle : valid output, brief stored (200)
  Generating --> Idle : model error, timeout or invalid output (502, previous brief kept)
  Generating --> Idle : PR deleted (nothing stored)
  Idle --> Idle : GET brief (no model call)
```

### P1 — Routes, cache and reload (task P1, visible in the demo)
- [x] AC-1 WHEN a client calls `GET /pulls/:id/brief`, the API shall return 200 with the stored PR brief of that PR, or with `brief: null` when none is stored. (verify: it, contract)
- [x] AC-2 The API shall make no model call and no GitHub call while it serves `GET /pulls/:id/brief`. (verify: it)
- [x] AC-3 WHEN a client calls `POST /pulls/:id/brief` and the generation succeeds, the API shall replace the stored PR brief of that PR with the new one and return 200 with it. (verify: it)
- [x] AC-4 The API shall keep the stored PR brief across server restarts. (verify: it)
- [x] AC-5 WHEN the API stores a PR brief, the API shall record in it the PR head SHA of the input snapshot it was generated from. (verify: it, contract)
- [x] AC-6 The API shall return 404 from both brief routes when the PR does not exist or belongs to another workspace. (verify: it)
- [x] AC-7 IF the `:id` path parameter of a brief route is not a UUID, THEN the API shall return 422. (verify: it)
- [x] AC-8 IF the PR has no changed files, THEN the API shall return 422 `brief_no_files` and make no model call. (verify: it)

### P1 — Inputs and their status (task P1, visible in the demo)
- [x] AC-9 WHEN the API generates a PR brief, the brief generator shall assemble only the brief inputs of the Reference table "Brief inputs", each from the source named there. (verify: unit)
- [x] AC-10 The API shall return with every PR brief one input entry per row of the Reference table "Brief inputs", each with its `status` (`used`, `used_stale`, `truncated` or `missing`), its `reason` for `missing` and its `note` when the table names one. (verify: contract, unit)
- [x] AC-11 IF the PR has no stored intent, THEN the brief generator shall generate the brief without it and report input `intent` as `missing` with reason `not_derived`. (verify: unit)
- [x] AC-12 WHILE the stored intent of the PR is stale, the brief generator shall send it marked as derived for an older commit and report input `intent` as `used_stale`. (verify: unit)
- [x] AC-13 IF the blast radius of the PR is degraded with reason `flag_off`, `index_failed` or `no_data`, THEN the brief generator shall generate the brief without it and report input `blast` as `missing` with that reason. (verify: unit)
- [x] AC-14 WHILE the blast radius of the PR is degraded with reason `index_partial` or `repo_too_large`, the brief generator shall send it and report input `blast` as `used` with that reason as its `note`. (verify: unit)
- [x] AC-15 The brief generator shall pick the linked issue by the linking rules of SPEC-06 Reference table 1 (closing keywords and GitHub closing issues, never from code blocks) and fetch the title and body of the first such issue from GitHub at generation time. (verify: unit)
- [x] AC-16 IF the PR names no linked issue by those rules, THEN the brief generator shall report input `linked_issue` as `missing` with reason `none_found`. (verify: unit)
- [x] AC-17 IF no GitHub token is configured or the issue fetch fails, THEN the brief generator shall generate the brief and report input `linked_issue` as `missing` with reason `github_unavailable`. (verify: unit)
- [x] AC-18 WHILE project context (SPEC-13) is not available on the server, the brief generator shall report input `specs` as `missing` with reason `not_available`. (verify: unit)
- [x] AC-19 WHERE project context is available, the brief generator shall send the context documents of the PR's repo that are attached to any enabled agent or to an enabled skill of an enabled agent, each path once, in path order. (verify: unit)
- [x] AC-20 WHERE project context is available, IF no context document of the PR's repo is attached that way, THEN the brief generator shall report input `specs` as `missing` with reason `none_attached`. (verify: unit)
- [x] AC-21 IF the PR description is empty, THEN the brief generator shall report input `description` as `missing` with reason `empty`. (verify: unit)

### P1 — Output and grounding (task P1, visible in the demo)
- [x] AC-22 The API shall return with every PR brief a `summary`, a list of risks and a list of review focus items. (verify: contract)
- [x] AC-23 WHEN the brief generator calls the model, the brief generator shall instruct it to state in the summary what the PR changes and why, in at most 600 characters. (verify: unit)
- [x] AC-24 WHEN the brief generator calls the model, the brief generator shall instruct it to write "The PR does not state why" in the summary when no input states the motivation of the PR, instead of inventing one. (verify: unit, manual)
- [x] AC-25 The API shall return every risk with `kind`, `title`, `explanation`, `severity` (`high`, `medium` or `low`) and at least one file in `file_refs`. (verify: contract)
- [x] AC-26 The API shall return every review focus item with `file`, `line` and `reason`. (verify: contract)
- [x] AC-27 The brief generator shall normalise every path of the model output to a repo-relative path (remove a leading `./` or `/` and a trailing `:N` or `:N-M`) and compare it with the allowed paths exactly and case-sensitively. (verify: unit)
- [x] AC-28 The brief generator shall keep in a risk's `file_refs` only paths that are files of the PR or, while input `blast` is not `missing`, files of the blast map (files of the changed symbols and caller files). (verify: unit)
- [x] AC-29 IF a risk has no allowed path left after grounding, THEN the brief generator shall drop that risk. (verify: unit)
- [x] AC-30 IF the file of a review focus item is not a file of the PR, THEN the brief generator shall drop that item. (verify: unit)
- [x] AC-31 IF the `line` of a review focus item is not inside a new-side line range of that file's diff hunks, THEN the brief generator shall drop that item. (verify: unit)
- [x] AC-32 WHEN the brief generator drops risks or review focus items, the API shall report their counts in `dropped.risks` and `dropped.review_focus` of the brief metadata. (verify: unit, contract)
- [x] AC-33 IF the `kind` of a risk is not an `IntentRiskKind` value, THEN the brief generator shall set it to `other`. (verify: unit)
- [x] AC-34 The API shall return the review focus items in the order the model gave them, as the reading order. (verify: unit)
- [x] AC-35 IF the model returns more than 6 risks or more than 8 review focus items, THEN the brief generator shall keep the first 6 risks and the first 8 items and count the rest as dropped. (verify: unit)

### P2 — One model call and its record
- [x] AC-36 WHEN the API generates a PR brief with an API key for the provider of the workspace's `risk_brief` feature model, the brief generator shall send exactly one request to that provider and model. (verify: unit, it)
- [x] AC-37 IF the model call errors, times out after 60 s or returns output that fails validation, THEN the brief generator shall send no further request to the provider in that generation. (verify: unit)
- [x] AC-38 The brief generator shall validate the model output against the brief output shape and the Reference table "Model output limits" before grounding. (verify: unit, contract)
- [x] AC-39 IF the model output fails validation, THEN the API shall return 502 `brief_model_output_invalid`. (verify: it)
- [x] AC-40 IF the model call errors or does not answer within 60 s, THEN the API shall return 502 `brief_model_failed`. (verify: it)
- [x] AC-41 IF a generation ends with an error, THEN the API shall keep the stored PR brief of that PR unchanged. (verify: it)
- [x] AC-42 IF no API key is set for the provider of the `risk_brief` feature model, THEN the API shall return 400 `no_api_key` with the provider name and make no model call. (verify: it)
- [x] AC-43 The `PrBrief` contract shall define `summary` and `review_focus` (`file`, `line`, `reason`) identically in both copies of `@devdigest/shared`. (verify: contract)
- [x] AC-44 WHEN a generation finishes, the API shall set `llm_calls` to 1 if the generation sent a request to the provider, and to 0 otherwise. (verify: unit)
- [x] AC-45 WHEN a generation ends with any `outcome` of the Reference table "Generation log fields", the API shall write exactly one `info` server log entry `brief: generated` with the fields of that table. (verify: unit)
- [x] AC-46 IF the price of the model is unknown, THEN the API shall set `cost_usd: null` in the brief metadata. (verify: unit)

### P2 — Input budget and no diff code
- [x] AC-47 The brief generator shall limit the whole model input (instructions and all inputs) to 8,000 tokens, counted as defined in the Reference table "Input budget", within the per-input caps of that table. (verify: unit)
- [x] AC-48 IF the model input exceeds a cap or the 8,000-token total, THEN the brief generator shall cut inputs in the cut order of the Reference table "Input budget", report each cut input as `truncated` and set `truncated: true` in the brief metadata. (verify: unit)
- [x] AC-49 The brief generator shall request at most 1,500 output tokens from the model. (verify: unit)
- [x] AC-50 The brief generator shall send for each PR file only its path, its smart diff role, its change status, its additions and deletions, and the new-side line ranges (`+c,d`) of its diff hunks. (verify: unit)
- [x] AC-51 The brief generator shall never send a diff hunk body line or the text after the closing `@@` of a hunk header to the model. (verify: unit)
- [x] AC-52 IF a PR file has no patch (binary or too large), THEN the brief generator shall send that file marked `no line data` with no line ranges. (verify: unit)
- [x] AC-53 The brief generator shall send every input text inside the untrusted data block, after the injection guard. (verify: unit)
- [x] AC-54 The brief generator shall remove HTML comments from and normalise Unicode (NFKC) in the PR description, the linked issue and the context documents before it counts their tokens. (verify: unit)

### P2 — Staleness
- [x] AC-55 WHEN the PR's current head SHA differs from the head SHA of its stored PR brief, the API shall return the brief with `stale: true` and stale reason `head_moved`. (verify: it)
- [x] AC-56 WHEN the stored PR brief was built by a brief generator version other than the current one, the API shall return it with `stale: true` and stale reason `generator_changed`. (verify: unit, it)
- [x] AC-57 WHEN the workspace changes the `risk_brief` feature model after a generation, the API shall not mark the stored PR brief stale. (verify: it)
- [x] AC-58 IF the stored PR brief does not parse against the current response contract, THEN `GET /pulls/:id/brief` shall return 200 with `brief: null`. (verify: it)

### P2 — Concurrency, limits and logging
- [x] AC-59 WHILE a generation of a PR is in progress, WHEN a client calls `POST /pulls/:id/brief` for that PR, the API shall return 409 `brief_generating` without starting another generation. (verify: it)
- [x] AC-60 IF the client disconnects during a generation, THEN the API shall finish the generation and store its PR brief. (verify: it)
- [x] AC-61 IF the PR is deleted while its generation is in progress, THEN the API shall store nothing, log the generation with `outcome: discarded` and write no `error` log entry. (verify: it)
- [x] AC-62 IF a workspace calls `POST /pulls/:id/brief` more than 10 times in one minute, THEN the API shall return 429. (verify: it)
- [x] AC-63 The API shall return and log only repo-relative paths, never an absolute clone path or a secret. (verify: unit, it)
- [x] AC-64 The API shall not write the text of the PR description, the linked issue or a context document to the server log. (verify: unit)

### Reference
**Brief inputs** (one entry per row in every PR brief; `status` precedence: `missing` > `used_stale` > `truncated` > `used`):

| Input | Owner · source (no model call) | Sent to the model | Statuses | `missing` reasons / `note` | AC |
|---|---|---|---|---|---|
| `title` | server pulls · stored PR (`PrDetail.title`) | PR title | `used`, `truncated` | — | AC-9, AC-10 |
| `description` | server pulls · stored PR (`PrDetail.body`) | PR description text | `used`, `truncated`, `missing` | `empty` | AC-21, AC-54 |
| `files` | server pulls · stored PR files (`PrFile`) + smart diff classifier (`SmartDiffRole`) | path, role, change status, +/−, new-side line ranges or `no line data` | `used`, `truncated` | — (no files → 422 `brief_no_files`) | AC-8, AC-50 … AC-52 |
| `intent` | server intent · stored intent (`PrIntentRecord`) | motivation, in scope, out of scope, risk areas, confidence | `used`, `used_stale`, `truncated`, `missing` | `not_derived` | AC-11, AC-12 |
| `blast` | server blast · repo-intel index (`BlastRadiusResponse`) | summary, ≤ 20 changed symbols, ≤ 30 caller files with caller counts, endpoints, crons | `used`, `truncated`, `missing` | missing: `flag_off`, `index_failed`, `no_data`; note: `index_partial`, `repo_too_large` | AC-13, AC-14, AC-28 |
| `linked_issue` | GitHub · first linked issue by SPEC-06 Reference table 1 (`IssueMeta`) | issue title and body | `used`, `truncated`, `missing` | `none_found`, `github_unavailable` | AC-15 … AC-17 |
| `specs` | server project context (SPEC-13) · context documents of the PR's repo | document path and text | `used`, `truncated`, `missing` | `not_available`, `none_attached` | AC-18 … AC-20 |

**Input budget** (unit: tokens of the `cl100k_base` encoding, counted by the server's tokenizer over the exact text of all messages sent to the model, instructions included; if the encoder is unavailable, `ceil(characters / 4)`; total ≤ 8,000; output ≤ 1,500):

| Input | Cap (tokens) | Cut order when over the total | How it is cut |
|---|---|---|---|
| Instructions and output shape | counted first, never cut | — | — |
| `title` + `description` | 1,200 | 3 (`description` only) | shorten from the end |
| `linked_issue` | 800 | 2 | shorten from the end |
| `intent` | 600 | — | shorten lists from the end to the cap |
| `blast` | 1,200 | 4 | drop caller files from the lowest caller count up |
| `files` | 1,800, ≤ 150 files | 5 `boilerplate`, 6 `docs`, 7 `tests`, 8 remaining files | drop file rows of that role from the smallest change (+/−) up |
| `specs` | 2,000 | 1 | drop whole documents from the end of the path order, then shorten the last one |

**Model output limits** (a breach of shape or length → `brief_model_output_invalid`; a count over the cap → AC-35): `summary` ≤ 600 characters; risk `title` ≤ 200; risk `explanation` ≤ 600; review focus `reason` ≤ 200; `line` an integer ≥ 1; `severity` one of `high`, `medium`, `low`; risks ≤ 6 and review focus items ≤ 8 after AC-35.

**Brief metadata** (returned with every PR brief): `head_sha`, `generated_at`, `generator_version`, `provider`, `model`, `llm_calls`, `input_tokens` (server count), `tokens_in` and `tokens_out` (as the provider reports them), `cost_usd` (or `null`), `truncated`, `dropped.risks`, `dropped.review_focus`, `stale`, `stale_reasons` (`head_moved`, `generator_changed`).

**Errors** (shared error shape; a failed generation keeps the stored brief):

| Condition | Status | Code | Model calls | AC |
|---|---|---|---|---|
| PR missing or in another workspace | 404 | `not_found` | 0 | AC-6 |
| `:id` not a UUID | 422 | validation error | 0 | AC-7 |
| PR has no changed files | 422 | `brief_no_files` | 0 | AC-8 |
| No API key for the `risk_brief` provider | 400 | `no_api_key` (+ provider) | 0 | AC-42 |
| A generation of the PR is in progress | 409 | `brief_generating` | 0 | AC-59 |
| Over 10 POST per minute | 429 | rate limited | 0 | AC-62 |
| Model error or no answer in 60 s | 502 | `brief_model_failed` | 1 | AC-40 |
| Model output fails validation | 502 | `brief_model_output_invalid` | 1 | AC-39 |

**Generation log fields** (one `info` entry `brief: generated` per `POST` that reaches input assembly): `pr_id`, `head_sha`, `provider`, `model`, `llm_calls`, `input_tokens`, `tokens_in`, `tokens_out`, `cost_usd`, `truncated`, `missing_inputs` (input names), `dropped_risks`, `dropped_focus`, `outcome` (`stored`, `failed`, `discarded`), `error_code` (for `failed`), `duration_ms`.

## Edge cases
- EC-1 PR without intent → brief generated, `intent: missing (not_derived)` (→ AC-11).
- EC-2 Intent derived for an older commit → sent with a marker, `used_stale` (→ AC-12).
- EC-3 Repo not indexed or repo-intel turned off → brief generated, `blast: missing` with the blast reason; risks may name only PR files (→ AC-13, AC-28).
- EC-4 Blast radius degraded by a partial or too-large index → used with a `note` (→ AC-14).
- EC-5 No GitHub token or GitHub down → `linked_issue: missing (github_unavailable)`, brief still generated (→ AC-17).
- EC-6 Project Context not implemented yet → `specs: missing (not_available)` (→ AC-18).
- EC-7 PR with no changed files → 422 `brief_no_files`, no model call (→ AC-8).
- EC-8 No API key → 400 `no_api_key`, no model call (→ AC-42).
- EC-9 Model times out after 60 s or errors → 502 `brief_model_failed`, previous brief kept, `llm_calls: 1` (→ AC-40, AC-41, AC-44).
- EC-10 Model returns invalid JSON or a too-long field → 502 `brief_model_output_invalid`, no repair request (→ AC-37, AC-39).
- EC-11 Model names a file outside the PR and the blast map, or with a `:12-18` suffix → suffix removed, unknown path dropped, risk dropped if no path is left (→ AC-27, AC-29).
- EC-12 Review focus item on a blast-map-only file or on a line outside every hunk → dropped (→ AC-30, AC-31).
- EC-13 Deleted file: no new-side lines → focus items on it are dropped, a risk on it is kept (→ AC-28, AC-31).
- EC-14 Binary or very large file without patch → sent as `no line data`; focus items on it are dropped (→ AC-31, AC-52).
- EC-15 Risk kind the product does not know (for example `db_migration`) → `other` (→ AC-33).
- EC-16 All risks or all focus items dropped → brief stored with empty lists and the dropped counts (→ AC-29, AC-32).
- EC-17 Two POST at once for the same PR → second gets 409 (→ AC-59).
- EC-18 User reloads or closes the page during the generation → generation finishes and is stored (→ AC-60).
- EC-19 New commit pushed during the generation → brief stored with the snapshot head SHA and returned stale on the next GET (→ AC-5, AC-55).
- EC-20 PR deleted during the generation → nothing stored, `outcome: discarded` (→ AC-61).
- EC-21 Stored brief from an older contract → `brief: null`, Generate offered again (→ AC-58).
- EC-22 Very large PR (hundreds of files) or long description → cut by the budget order, inputs `truncated` (→ AC-48).
- EC-23 Closed or merged PR → brief allowed like for an open PR (→ AC-3).
- EC-24 PR description with an HTML comment or an instruction to the model → comment removed, text sent as untrusted data (→ AC-53, AC-54).
- EC-25 Workspace switches the `risk_brief` model → brief not stale; Regenerate uses the new model (→ AC-36, AC-57).
- EC-26 PR of another workspace → 404; a malformed `:id` → 422 (→ AC-6, AC-7).

## Non-functional requirements
- NFR-1 performance — `GET /pulls/:id/brief` answers from stored data in ≤ 200 ms p95 on the dev stack; `POST` spends ≤ 5 s assembling inputs plus at most 60 s on the model call (AC-2, AC-40). (verify: it)
- NFR-2 cost — 0 model calls per `GET` and per page reload; at most 1 provider request per `POST`, no repair or transport retry; `llm_calls` is 0 or 1 (AC-2, AC-36, AC-37, AC-44). (verify: unit, it)
- NFR-3 security — every input text goes to the model inside the untrusted data block; no diff code reaches the model; model output is shape-checked and grounded; logs carry no PR, issue or document text, no absolute path and no secret (AC-51, AC-53, AC-63, AC-64). (verify: unit)
- NFR-4 compatibility — `summary` and `review_focus` are added to `PrBrief` in both copies of `@devdigest/shared` with a byte-identical diff; existing intent, blast and smart diff routes and contracts are unchanged (AC-43). (verify: contract)
- NFR-5 observability — exactly one `info` log entry `brief: generated` per generation with the fields of the Reference table "Generation log fields" (AC-45). (verify: unit)
- NFR-6 testing — hermetic: tests use a mock LLM and a mock GitHub; they assert the provider request count, that no `+`/`-` line or hunk header tail of a fixture patch appears in the model messages, that invented paths are dropped, and the cache and stale rules. (verify: unit, it)
- NFR-7 rate-limit — `POST /pulls/:id/brief` is capped at 10 requests per minute per workspace and covered by its own test, because rate limiting is off in the test environment (AC-62). (verify: it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| PR title, description, head SHA, files with +/− and patch | server pulls · stored PR (`PrDetail`, `PrFile`) | last PR sync from GitHub | no GitHub call at generation; only new-side line ranges of the patch leave the server |
| File role | server smart diff classifier (`SmartDiffRole`) | deterministic rules of SPEC-08 | no model call; used for ordering and cutting |
| Intent | server intent · stored intent (`PrIntentRecord`, `stale`) | the last intent derivation (SPEC-06) | never derived here (NG-1) |
| Blast radius | server blast · repo-intel index (`BlastRadiusResponse`) | the repo-intel index at its last indexed SHA | no model call; also defines the allowed risk paths |
| Linked issue | GitHub · issue title and body (`IssueMeta`) | GitHub at generation time | needs the GitHub token; failure is not fatal |
| Context documents | server project context (SPEC-13) | the repo clone at its last sync | `not_available` until SPEC-13 is implemented |
| Model choice | server settings · `risk_brief` feature model (`FeatureModelChoice`) | workspace settings | read per generation |
| PR brief | server brief · stored PR brief, `GET`/`POST /pulls/:id/brief` (`PrBriefResponse`, `PrBrief`) | the latest generation per PR | survives restart; stale by head SHA and generator version |

```mermaid
sequenceDiagram
  participant C as Client
  participant API as API (brief)
  participant DB as Stored PR, intent, brief
  participant RI as repo-intel index
  participant GH as GitHub
  participant LLM as LLM provider (risk_brief)
  C->>API: POST /pulls/:id/brief
  alt generation in progress
    API-->>C: 409 brief_generating
  end
  API->>DB: PR snapshot, files, stored intent
  API->>RI: blast radius of the PR
  RI-->>API: map or degraded reason
  opt linked issue found
    API->>GH: issue title and body
    GH-->>API: issue or error (missing: github_unavailable)
  end
  API->>API: input status, 8,000-token budget, untrusted block
  API->>LLM: exactly one structured request (60 s, no retry)
  alt error, timeout or invalid output
    LLM-->>API: failure
    API-->>C: 502, stored brief unchanged
  else valid output
    LLM-->>API: summary, risks, review focus
    API->>API: ground paths and lines, drop the rest
    API->>DB: store brief with snapshot head SHA
    API-->>C: 200 PrBriefResponse
  end
  C->>API: GET /pulls/:id/brief (reload)
  API->>DB: stored brief
  API-->>C: 200 brief with stale flags (no model call)
```

Boundary contracts:
- `GET /pulls/:id/brief` → 200 `PrBriefResponse` `{ brief: <PR brief> | null }`.
- `POST /pulls/:id/brief` (no body) → 200 `PrBriefResponse` with the new brief, or an error of the Reference table "Errors". The call is synchronous: no job, no SSE.
- A PR brief carries `summary`, `risks[]` (`Risk`: `kind` from `IntentRiskKind`, `title`, `explanation`, `severity`, `file_refs[]` of repo-relative paths), `review_focus[]` (`file`, `line` on the new side, `reason`), `inputs[]` (`name`, `status`, `reason`, `note`) and the brief metadata. `PrBrief` gains `summary` and `review_focus` in both copies of `@devdigest/shared`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| PR title and description | written by the PR author | inside the untrusted data block; HTML comments removed; NFKC; capped | AC-53, AC-54 |
| Linked issue title and body | third-party text from GitHub | inside the untrusted data block; HTML comments removed; NFKC; capped | AC-53, AC-54 |
| Context document text | repo file content | inside the untrusted data block; capped; cut first | AC-48, AC-53 |
| File paths, symbol names, blast summary, intent text | repo content and earlier model output | inside the untrusted data block | AC-53 |
| Diff patch | repo code | only new-side line ranges are derived; bodies and header tails never sent | AC-50, AC-51 |
| Model output | LLM text | shape and length validation; path normalisation and grounding; kind mapped to `IntentRiskKind` | AC-27, AC-29, AC-33, AC-38 |

## Open questions
- Q-1 Should the INTENT card risk chips be hidden or renamed once a PR brief exists, so that the Overview does not show two "Risk areas" lists? — non-blocking — user — keep both for M5 (user decision Q-7); revisit with a SPEC-07 revision.
- Q-2 Does `PrBrief` keep `intent`, `blast` and `history` as required fields, or does the brief route answer with a separate response contract that embeds the brief? — non-blocking — для planner — keep `PrBrief` backward compatible and return the new fields through `PrBriefResponse`; do not embed intent or blast snapshots (the cards read their own routes).
- Q-3 Where the brief prompt text lives (server module or `reviewer-core`) and how the generator version is numbered. — non-blocking — для planner — any place that keeps the injection guard semantics of AC-53.
- Q-4 AC-24 depends on model behaviour and can only be proven with a mock that returns the phrase plus one manual demo run. — non-blocking — user — accept unit (instruction text present) plus manual check in the demo.
