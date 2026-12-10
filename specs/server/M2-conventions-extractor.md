# Spec: Conventions Extractor (server)
Spec ID: SPEC-19
Status: approved
Supersedes: —
Milestone: M2 · Related: SPEC-20 ([specs/client/M2-conventions-extractor.md](../client/M2-conventions-extractor.md)), SPEC-04 ([specs/server/M2-skills.md](M2-skills.md)), SPEC-10 ([specs/mcp/M4-devdigest-mcp.md](../mcp/M4-devdigest-mcp.md)) · Design: `screen_conv_conf.jsx` (ConventionCard, ScreenConventions), `data.jsx` (CONVENTIONS), artboards "Conventions (N7)" and "Conventions · empty"; L02 task screenshots (candidate card, Create skill modal, trace)
Revision: R1 · 2026-12-10 · code review: output cap 3,000 → 8,000 tokens (AC-35), more credential spellings in "Secret-like lines" (AC-24)

## Problem and user
A workspace user who sets up reviewer agents for a repo has to write the repo's house
rules (naming, error handling, structure) into skills by hand. Today DevDigest has the
pieces but no feature: the stored conventions of a repo are never written, the
`ConventionCandidate` contract in `@devdigest/shared` has no caller, the `conventions`
feature model in Settings has no caller, and `GET /repos/:id/conventions` only returns
raw samples and convention files for the MCP tool `get_conventions` (SPEC-10). A
candidate also cannot be "not decided yet": the stored accepted flag has only two values.

With this feature the API runs a convention scan of a repo on request. Code picks the
files (linter and formatter configs plus the top-ranked files of the repo-intel index),
one structured model call of the `conventions` feature model proposes convention
candidates, and code keeps only candidates whose evidence (file path and snippet) is
really in a sampled file. The user then accepts, rejects or edits each candidate and
creates one or more skills (`type: convention`, `source: extracted`) from the accepted
ones. A skill created this way is an ordinary skill: it links to agents on the existing
Skills tab and appears in the run trace (SPEC-04).

```mermaid
flowchart LR
  scan[POST extract] --> pick[Code picks configs + top-ranked files]
  pick --> call[Exactly one structured model call]
  call --> ground[Code grounds evidence, drops the rest]
  ground --> store[Replace pending candidates, keep accepted and rejected]
  store --> review[User: accept / reject / edit / undo]
  review --> skill[Create skill from chosen accepted candidates]
  skill --> link[Link to an agent on the Skills tab]
  link --> run[Review run: skill in prompt and trace]
```

### Task acceptance map
| Task item | Priority | AC |
|---|---|---|
| Extraction returns a candidate list; each can be accepted or rejected | P1 | AC-1, AC-14, AC-36, AC-37, AC-38 |
| A skill is created from accepted candidates; rejected ones are excluded | P1 | AC-47, AC-48, AC-50, AC-51 |
| The skill links to an agent and a review runs with it | P1 | AC-58, AC-59 |
| Evidence is a real file and snippet, with lines for a GitHub link | P2 | AC-19, AC-20, AC-21, AC-26, AC-27 |
| Ungrounded candidates dropped by code, without a model | P2 | AC-19 … AC-25, AC-29 |
| Files chosen by code from `getConventionSamples`, one model call per scan | P2 | AC-8, AC-9, AC-10, AC-11, AC-12 |
| Convention text and skill text editable before save | P2 | AC-40, AC-41, AC-47 |
| Skill saved with type `convention` and source `extracted`, visible in the trace | P2 | AC-48, AC-49, AC-59 |
| Server tested with the LLM mock; tests and typecheck green | P2 | NFR-6 |
| Several skills from accepted candidates | P3 | AC-50, AC-52, AC-53 |
| Re-scan does not duplicate accepted candidates | P3 | AC-30, AC-31, AC-32, AC-33 |
| Empty state before the first scan; clear error when it failed | P3 | AC-2, AC-15, AC-16, AC-17, AC-18 |

## Goals / Non-goals
**Goals**
- G-1 Propose convention candidates for a repo from files chosen by code, with exactly one model call per convention scan.
- G-2 Keep only candidates whose evidence is a real snippet of a sampled file, with line numbers and the scanned commit computed by code.
- G-3 Store candidates with a three-state decision (`pending`, `accepted`, `rejected`) that survives restarts and re-scans without duplicates.
- G-4 Create skills of type `convention` and source `extracted` from chosen accepted candidates, remembering which candidate went into which skill.
- G-5 Report every scan honestly: status, error, counts of dropped candidates by reason, cost, and staleness against the repo head.
- G-6 Leave `GET /repos/:id/conventions` and the MCP tool `get_conventions` unchanged.

**Non-goals**
- NG-1 A second model call (file selection by the model, repair or retry); code picks the files.
- NG-2 Background jobs, SSE or a job queue for the scan; `POST` is synchronous.
- NG-3 Updating an existing skill from candidates; every save creates a new skill.
- NG-4 Re-checking evidence after the scan; evidence is checked only at scan time, staleness is reported instead.
- NG-5 Editing the evidence or the category of a candidate; only the rule text is editable.
- NG-6 Linking the new skill to agents in the same request; linking stays on the agent Skills tab (`/agents/:id/skills`).
- NG-7 Changes to the review engine, the skill prompt block or the trace format.
- NG-8 Changing the default model of the `conventions` feature model.
- NG-9 Reading agent instruction files (`CLAUDE.md`, `AGENTS.md`, skill files, CONTRIBUTING) as scan input; they already state rules and would be echoed back.

## User stories
- US-1 As a workspace user, I want to scan a repo and get convention candidates with the scan status, so that I see what the repo's house rules are. (G-1, G-5 → AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-13, AC-14)
- US-2 As a workspace user, I want the scan to read files that code picked and call the model once, so that the cost is bounded and predictable. (G-1 → AC-8, AC-9, AC-10, AC-11, AC-12, AC-34, AC-35)
- US-3 As a workspace user, I want each candidate backed by a real snippet with file lines and a commit, so that I can check it on GitHub and trust it. (G-2 → AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29)
- US-4 As a workspace user, I want to accept, reject, undo and edit candidates one by one or all pending at once, so that only rules I agree with reach a skill. (G-3 → AC-36, AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45, AC-46)
- US-5 As a workspace user, I want a re-scan to keep my decisions and not propose them again, so that I review only new candidates. (G-3 → AC-30, AC-31, AC-32, AC-33)
- US-6 As a workspace user, I want a clear error when a scan cannot run or fails, with my previous candidates kept, so that I know what to fix. (G-5 → AC-15, AC-16, AC-17, AC-18, AC-60, AC-61)
- US-7 As a workspace user, I want to create one or more skills from chosen accepted candidates with my name, description, type, body and enabled choice, so that I control what reaches an agent's prompt. (G-4 → AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54, AC-55, AC-56, AC-57)
- US-8 As a workspace user, I want the new skill to work like any skill, so that I link it to an agent and see it in the run trace. (G-4 → AC-58, AC-59)
- US-9 As a coding agent, I want `get_conventions` to answer exactly as before, so that the MCP integration keeps working. (G-6 → AC-62)

## Acceptance criteria (EARS)
Convention scan of one repo (stored candidates are kept in every state except where a successful scan replaces pending ones):

```mermaid
stateDiagram-v2
  [*] --> None
  None --> Running : POST extract
  Done --> Running : POST extract (Re-scan)
  Failed --> Running : POST extract
  Running --> Running : POST extract again (409 conventions_scan_running)
  Running --> Done : valid output, pending replaced (200)
  Running --> Failed : model error, timeout, invalid output (502, candidates unchanged)
  Running --> Failed : no answer within 90 s after start (scan_interrupted)
  Done --> Done : GET candidates (no model call)
```

### P1 — Routes and scan state
- [ ] AC-1 WHEN a client calls `GET /repos/:id/conventions/candidates`, the API shall return 200 with a `ConventionCandidatesResponse`: the repo id and full name, the latest convention scan (or `scan: null`), `stale`, and every stored candidate of the repo ordered by confidence descending, then by rule text. (verify: it, contract)
- [ ] AC-2 IF the repo has never been scanned, THEN `GET /repos/:id/conventions/candidates` shall return `scan: null` and an empty candidate list. (verify: it)
- [ ] AC-3 The API shall make no model call, no GitHub call and no clone file read while it serves `GET /repos/:id/conventions/candidates`. (verify: it)
- [ ] AC-4 The API shall keep stored candidates and the latest convention scan across server restarts. (verify: it)
- [ ] AC-5 The API shall return 404 from every route of this spec when the repo, the candidate or the skill target does not exist or belongs to another workspace. (verify: it)
- [ ] AC-6 IF a `:id` or candidate id path parameter is not a UUID, THEN the API shall return 422. (verify: it)
- [ ] AC-7 WHEN the head SHA of the repo's default branch known to the server differs from the SHA of the latest successful convention scan, the API shall return `stale: true`. (verify: unit, it)

### P1 — One scan, one model call
- [ ] AC-8 WHEN a client calls `POST /repos/:id/conventions/extract`, the conventions extractor shall build the scan input only from the files of the Reference table "Scan input". (verify: unit)
- [ ] AC-9 The conventions extractor shall take the sample files from the repo-intel convention samples (top-ranked files without tests, configs and migrations), at most 12. (verify: unit)
- [ ] AC-10 WHEN the conventions extractor has an API key for the provider of the workspace's `conventions` feature model and at least one input file, the conventions extractor shall send exactly one structured request to that provider and model per scan. (verify: unit, it)
- [ ] AC-11 IF the model call errors, times out after 60 s or returns output that fails validation, THEN the conventions extractor shall send no further request to the provider in that scan. (verify: unit)
- [ ] AC-12 The conventions extractor shall send the accepted and rejected rules already stored for the repo to the model in the same request as rules not to propose again, within the limit of the Reference table "Scan input". (verify: unit)
- [ ] AC-13 WHEN a scan succeeds, the API shall return 200 with the same `ConventionCandidatesResponse` as `GET /repos/:id/conventions/candidates`. (verify: it, contract)
- [ ] AC-14 WHEN a scan succeeds, the API shall store the convention scan with the fields of the Reference table "Convention scan". (verify: it, contract)
- [ ] AC-15 IF no API key is set for the provider of the `conventions` feature model, THEN the API shall return 400 `no_api_key` with the provider name and make no model call. (verify: it)
- [ ] AC-16 IF the repo has no clone on the server, THEN the API shall return 409 `conventions_clone_unavailable` and make no model call. (verify: it)
- [ ] AC-17 IF the scan input has no file after selection, THEN the API shall return 422 `conventions_no_samples` and make no model call. (verify: unit, it)
- [ ] AC-18 IF a scan ends with an error after the model call started, THEN the API shall store the convention scan with `status: failed` and its error code, and keep every stored candidate unchanged. (verify: it)

### P2 — Grounding of evidence
- [ ] AC-19 The conventions extractor shall keep a candidate only when its evidence path, normalised to a repo-relative path (leading `./` or `/` and a trailing `:N` or `:N-M` removed), equals exactly one path of the scan input. (verify: unit)
- [ ] AC-20 The conventions extractor shall keep a candidate only when its snippet matches a contiguous run of lines of the text of that file sent to the model, by the matching rule of the Reference table "Snippet matching". (verify: unit)
- [ ] AC-21 WHEN a snippet matches, the conventions extractor shall store as evidence the exact file text of the matched lines and their 1-based start and end line numbers, not the model's snippet text. (verify: unit)
- [ ] AC-22 IF a snippet matches at more than one place in the file, THEN the conventions extractor shall use the first match. (verify: unit)
- [ ] AC-23 IF a snippet is empty, only whitespace, longer than 20 lines or longer than 1,500 characters, THEN the conventions extractor shall drop the candidate with reason `snippet_too_long` or `invalid`. (verify: unit)
- [ ] AC-24 IF the matched evidence contains a line that matches a pattern of the Reference table "Secret-like lines", THEN the conventions extractor shall drop the candidate with reason `secret_like`. (verify: unit)
- [ ] AC-25 WHEN the conventions extractor drops a candidate, the API shall count it under its reason of the Reference table "Drop reasons" in the convention scan. (verify: unit, contract)
- [ ] AC-26 The API shall return every candidate with `rule`, `category`, `evidence_path`, `evidence_start_line`, `evidence_end_line`, `evidence_snippet`, `confidence`, `status`, `accepted`, `edited` and `skill`. (verify: contract)
- [ ] AC-27 WHEN a scan starts, the conventions extractor shall record the commit SHA of the clone it reads as the scan SHA. (verify: unit, it)
- [ ] AC-28 The conventions extractor shall normalise every category to lowercase trimmed text of at most 40 characters, and set it to `general` when the model gives none. (verify: unit)
- [ ] AC-29 IF the model returns more than 20 grounded candidates, THEN the conventions extractor shall keep the 20 with the highest confidence and count the rest under reason `over_limit`. (verify: unit)

### P3 — Re-scan without duplicates
- [ ] AC-30 WHEN a scan succeeds, the API shall replace all `pending` candidates of the repo with the new kept candidates in one atomic write. (verify: it)
- [ ] AC-31 WHEN a scan succeeds, the API shall keep every `accepted` and `rejected` candidate of the repo with its rule, status and skill unchanged. (verify: it)
- [ ] AC-32 IF a new candidate has the same normalised rule (Reference table "Snippet matching", rule normalisation) as a stored `accepted` or `rejected` candidate of the repo, THEN the conventions extractor shall drop it with reason `duplicate`. (verify: unit)
- [ ] AC-33 IF a new candidate has the same evidence path and evidence lines as a stored `accepted` or `rejected` candidate or as an earlier candidate of the same scan, THEN the conventions extractor shall drop it with reason `duplicate`. (verify: unit)

### P2 — Input limits of the scan
- [ ] AC-34 The conventions extractor shall limit the model input to the caps of the Reference table "Scan input" and cut text only on Unicode code point boundaries. (verify: unit)
- [ ] AC-35 The conventions extractor shall request at most 8,000 output tokens from the model. (verify: unit)

### P1 — Decisions on candidates
- [ ] AC-36 WHEN a client calls `PATCH /repos/:id/conventions/candidates/:candidateId` with `status: accepted`, the API shall set the candidate to `accepted` and return it. (verify: it)
- [ ] AC-37 WHEN a client calls `PATCH /repos/:id/conventions/candidates/:candidateId` with `status: rejected`, the API shall set the candidate to `rejected` and return it. (verify: it)
- [ ] AC-38 The API shall return `accepted: true` for a candidate exactly when its `status` is `accepted`. (verify: contract)
- [ ] AC-39 WHEN a client calls `PATCH /repos/:id/conventions/candidates/:candidateId` with `status: pending`, the API shall set the candidate back to `pending` (undo). (verify: it)
- [ ] AC-40 WHEN a client calls `PATCH /repos/:id/conventions/candidates/:candidateId` with a `rule`, the API shall store the trimmed rule text and set `edited: true`. (verify: it)
- [ ] AC-41 IF a `rule` in a candidate update is empty after trimming or longer than 500 characters, THEN the API shall return 422 and keep the candidate unchanged. (verify: it, contract)
- [ ] AC-42 WHEN the rule of a candidate is edited, the API shall keep its status, evidence and skill unchanged. (verify: it)
- [ ] AC-43 WHEN a client calls `POST /repos/:id/conventions/candidates/bulk` with `action: accept_pending`, the API shall set every `pending` candidate of the repo to `accepted`. (verify: it)
- [ ] AC-44 WHEN a client calls `POST /repos/:id/conventions/candidates/bulk` with `action: reject_pending`, the API shall set every `pending` candidate of the repo to `rejected`. (verify: it)
- [ ] AC-45 WHEN a client calls `POST /repos/:id/conventions/candidates/bulk` with `action: reset_accepted`, the API shall set every `accepted` candidate of the repo that is in no skill back to `pending`. (verify: it)
- [ ] AC-46 WHEN a bulk action finishes, the API shall return the full `ConventionCandidatesResponse` of the repo. (verify: it, contract)

### P1 — Skills from accepted candidates
- [ ] AC-47 WHEN a client calls `POST /repos/:id/conventions/skills` with a name, description, type, body, enabled flag and candidate ids, the API shall create one skill with exactly that name, description, type, body and enabled flag. (verify: it)
- [ ] AC-48 The API shall store every skill created by `POST /repos/:id/conventions/skills` with `source: extracted`. (verify: it, contract)
- [ ] AC-49 WHEN the request of `POST /repos/:id/conventions/skills` has no `type`, the API shall create the skill with `type: convention`. (verify: it)
- [ ] AC-50 WHEN `POST /repos/:id/conventions/skills` creates a skill, the API shall record that skill on each listed candidate and return each of them with `skill: { id, name }` in the same atomic write as the skill. (verify: it)
- [ ] AC-51 IF a listed candidate id is not an `accepted` candidate of that repo, or the list is empty, THEN the API shall return 422 `conventions_invalid_candidates` and create no skill. (verify: it)
- [ ] AC-52 WHEN a listed candidate is already in a skill, the API shall record the new skill on it in place of the old one. (verify: it)
- [ ] AC-53 WHEN a skill is deleted, the API shall return its former candidates with `skill: null` and their status unchanged. (verify: it)
- [ ] AC-54 IF the skill name is not a slug (lowercase letters, digits and single dashes, 1–80 characters), THEN `POST /repos/:id/conventions/skills` shall return 422 and create no skill. (verify: it, contract)
- [ ] AC-55 IF the description, body or type breaks the skill limits of SPEC-04 (`SKILL_DESCRIPTION_MAX`, `SKILL_BODY_MAX`, `SkillType`), THEN `POST /repos/:id/conventions/skills` shall return 422 and create no skill. (verify: it)
- [ ] AC-56 WHEN a skill is created from candidates, the API shall set its `evidence_files` to the distinct evidence paths of the listed candidates in path order. (verify: it)
- [ ] AC-57 WHEN `POST /repos/:id/conventions/skills` succeeds, the API shall return 201 with the created `Skill`. (verify: it, contract)
- [ ] AC-58 The API shall treat a skill created from candidates like any other skill in `GET /skills`, `PUT /skills/:id`, `DELETE /skills/:id` and `POST /agents/:id/skills`. (verify: it)
- [ ] AC-59 WHEN a review run uses an agent linked to an enabled skill created from candidates, the run executor shall include that skill in the `## Skills / rules` block and record its name in `prompt_assembly.skill_names` of the trace. (verify: it)

### P2 — Concurrency of the scan
- [ ] AC-60 WHILE a convention scan of the repo is running, WHEN a client calls `POST /repos/:id/conventions/extract` for that repo, the API shall return 409 `conventions_scan_running` without starting another scan. (verify: it)
- [ ] AC-61 IF a convention scan is still `running` 90 s after it started, THEN the API shall report it as `failed` with error `scan_interrupted`. (verify: unit, it)

### P2 — Compatibility, logging and limits
- [ ] AC-62 The API shall keep the path, response contract `RepoConventions` and behaviour of `GET /repos/:id/conventions` unchanged. (verify: it, contract)
- [ ] AC-63 WHEN a scan ends with any outcome, the API shall write exactly one `info` server log entry `conventions: scanned` with the fields of the Reference table "Scan log fields". (verify: unit)
- [ ] AC-64 IF a workspace calls `POST /repos/:id/conventions/extract` more than 10 times in one minute, THEN the API shall return 429. (verify: it)
- [ ] AC-65 The API shall return and log only repo-relative paths, never an absolute clone path. (verify: unit, it)
- [ ] AC-66 The API shall not write file content, snippets or rule text to the server log. (verify: unit)
- [ ] AC-67 The conventions extractor shall send every file text to the model inside the untrusted data block, after the injection guard. (verify: unit)
- [ ] AC-68 The conventions extractor shall validate the model output against the Reference table "Model output limits" before grounding. (verify: unit)
- [ ] AC-69 IF the model output fails validation, THEN the API shall return 502 `conventions_model_output_invalid`. (verify: it)
- [ ] AC-70 IF the model call errors or does not answer within 60 s, THEN the API shall return 502 `conventions_model_failed`. (verify: it)
- [ ] AC-71 The `ConventionCandidate`, `ConventionScan` and `ConventionCandidatesResponse` contracts and the request bodies of this spec shall be identical in both copies of `@devdigest/shared`. (verify: contract)

### Reference
**Scan input** (built by code, no model call):

| Part | Source | Cap |
|---|---|---|
| Config files | clone files of the `lint_config` group of the existing convention patterns, plus `tsconfig.json` and `tsconfig.*.json` at any depth up to 2 | ≤ 8 files, ≤ 65,536 bytes each on disk (larger ones skipped) |
| Sample files | repo-intel convention samples (`getConventionSamples`) | ≤ 12 files |
| Text per file | file text from the start | ≤ 6,000 characters (cut on a code point boundary) |
| All file text | configs first, then samples in rank order | ≤ 40,000 characters; files that do not fit are skipped and counted in `skipped_files` |
| Known rules | stored `accepted` and `rejected` rules of the repo, confidence order | ≤ 50 rules, ≤ 6,000 characters |

**Model output limits** (a breach of shape or length → `conventions_model_output_invalid`): at most 40 candidates; `rule` 1–500 characters; `category` ≤ 60 characters or absent; `evidence_path` ≤ 400 characters; `evidence_snippet` ≤ 4,000 characters; `confidence` a number in 0–1.

**Snippet matching**: both texts are compared line by line after CRLF → LF, removal of trailing whitespace on each line and removal of empty lines at the start and end of the snippet; leading indentation must match after removing the indentation common to all snippet lines and to the matched file lines. Rule normalisation (for duplicates): lowercase, whitespace runs collapsed to one space, trimmed, one trailing `.` removed.

**Drop reasons**: `path_not_sampled`, `snippet_not_found`, `snippet_too_long`, `invalid`, `secret_like`, `duplicate`, `over_limit`.

**Secret-like lines**: a line containing `-----BEGIN` and `PRIVATE KEY`; a token starting `sk-`, `ghp_`, `gho_`, `github_pat_`, `xox`, `AKIA` followed by at least 16 letters or digits; an assignment whose key contains `password`, `secret`, `token` or `api_key` (any case; also spelled `apiKey` or `api-key`; with or without a type annotation) and whose value is a quoted literal of at least 8 characters.

**Convention scan** (`ConventionScan`): `status` (`running`, `done`, `failed`), `started_at`, `finished_at`, `sha`, `sampled_files` (count of files sent), `skipped_files`, `index_status` (repo-intel status at scan time), `proposed`, `kept`, `dropped` (count per drop reason), `error` (code or `null`), `provider`, `model`, `llm_calls` (0 or 1), `tokens_in`, `tokens_out`, `cost_usd` (or `null`).

**Candidate** (`ConventionCandidate`): `id`, `rule`, `category`, `evidence_path`, `evidence_start_line`, `evidence_end_line`, `evidence_snippet`, `confidence`, `status` (`pending`, `accepted`, `rejected`), `accepted` (derived), `edited`, `skill` (`{ id, name }` or `null`).

**Routes**:

| Route | Body | Success | Model calls |
|---|---|---|---|
| `GET /repos/:id/conventions/candidates` | — | 200 `ConventionCandidatesResponse` | 0 |
| `POST /repos/:id/conventions/extract` | — | 200 `ConventionCandidatesResponse` | 0 or 1 |
| `PATCH /repos/:id/conventions/candidates/:candidateId` | `{ status? , rule? }` (at least one) | 200 `ConventionCandidate` | 0 |
| `POST /repos/:id/conventions/candidates/bulk` | `{ action: accept_pending \| reject_pending \| reset_accepted }` | 200 `ConventionCandidatesResponse` | 0 |
| `POST /repos/:id/conventions/skills` | `{ name, description, type?, body, enabled, candidate_ids }` | 201 `Skill` | 0 |
| `GET /repos/:id/conventions` (unchanged, MCP) | — | 200 `RepoConventions` | 0 |

**Errors** (shared error shape):

| Condition | Status | Code | Model calls | AC |
|---|---|---|---|---|
| Repo, candidate or skill target missing or in another workspace | 404 | `not_found` | 0 | AC-5 |
| Path id not a UUID, or invalid body | 422 | validation error | 0 | AC-6, AC-41, AC-54, AC-55 |
| No API key for the `conventions` provider | 400 | `no_api_key` (+ provider) | 0 | AC-15 |
| No clone | 409 | `conventions_clone_unavailable` | 0 | AC-16 |
| No input file | 422 | `conventions_no_samples` | 0 | AC-17 |
| Scan already running | 409 | `conventions_scan_running` | 0 | AC-60 |
| Over 10 scans per minute | 429 | rate limited | 0 | AC-64 |
| Model error or no answer in 60 s | 502 | `conventions_model_failed` | 1 | AC-70 |
| Model output invalid | 502 | `conventions_model_output_invalid` | 1 | AC-69 |
| Candidate list empty or not accepted | 422 | `conventions_invalid_candidates` | 0 | AC-51 |

**Scan log fields** (`conventions: scanned`): `repo_id`, `sha`, `outcome` (`done`, `failed`, `rejected_before_call`), `error`, `sampled_files`, `skipped_files`, `proposed`, `kept`, `dropped` (per reason), `provider`, `model`, `llm_calls`, `tokens_in`, `tokens_out`, `cost_usd`, `duration_ms`.

## Edge cases
- EC-1 Repo never scanned → `scan: null`, empty list (→ AC-2).
- EC-2 No API key for the provider → 400 `no_api_key`, no model call (→ AC-15).
- EC-3 Repo not cloned → 409 `conventions_clone_unavailable` (→ AC-16).
- EC-4 Repo-intel index missing, partial or turned off → samples may be empty; configs still used; `index_status` recorded; no file at all → 422 `conventions_no_samples` (→ AC-9, AC-14, AC-17).
- EC-5 Model invents a path or a path with `:12-18` → suffix removed, unknown path dropped as `path_not_sampled` (→ AC-19).
- EC-6 Snippet differs only in trailing spaces, CRLF or common indentation → kept; any other difference → `snippet_not_found` (→ AC-20).
- EC-7 Snippet appears twice in a file → first match (→ AC-22).
- EC-8 Snippet with a private key or token → dropped as `secret_like` (→ AC-24).
- EC-9 Snippet in the part of a file cut by the per-file cap → `snippet_not_found` (→ AC-20, AC-34).
- EC-10 All candidates dropped → scan `done`, `kept: 0`, counts per reason, pending replaced by nothing (→ AC-25, AC-30).
- EC-11 Model returns 35 valid candidates → at most 20 kept by confidence, rest `over_limit` (→ AC-29).
- EC-12 Model times out, errors or returns invalid JSON → 502, scan `failed`, candidates unchanged, no retry (→ AC-11, AC-18, AC-69, AC-70).
- EC-13 Re-scan proposes an accepted rule again, with other words in capitals or a trailing dot → `duplicate` (→ AC-32).
- EC-14 Re-scan proposes a rejected rule with the same evidence lines → `duplicate` (→ AC-33).
- EC-15 Two scans of one repo at once → second gets 409 (→ AC-60).
- EC-16 Server restarts during a scan → scan reported `failed` with `scan_interrupted` after 90 s, new scan allowed (→ AC-61).
- EC-17 PATCH on a pending candidate that a parallel re-scan just replaced → 404 (→ AC-5, AC-30).
- EC-18 Rule edited to empty or over 500 characters → 422 (→ AC-41).
- EC-19 Skill request with a rejected or pending candidate, or none → 422, no skill (→ AC-51).
- EC-20 Skill name `Repo Conventions` (not a slug) → 422 (→ AC-54).
- EC-21 A skill named `repo-conventions` already exists in the workspace → a second skill with that name is created; names are not unique (→ AC-47, NG-3).
- EC-22 Accepted candidate already in skill A goes into skill B → candidate shows B (→ AC-52).
- EC-23 Skill deleted → its candidates keep `accepted`, `skill: null` (→ AC-53).
- EC-24 New commits on the default branch after a scan → `stale: true`; evidence not re-checked (→ AC-7, NG-4).
- EC-25 Extracted skill saved disabled → not in any prompt until enabled (→ AC-59).
- EC-26 Repo of another workspace → 404 (→ AC-5).
- EC-27 File with emoji cut at the per-file cap → cut on a code point boundary (→ AC-34).

## Non-functional requirements
- NFR-1 performance — `GET /repos/:id/conventions/candidates` answers from stored data in ≤ 200 ms p95 for 200 candidates on the dev stack; `POST …/extract` spends ≤ 5 s reading files plus at most 60 s on the model call (AC-3, AC-70). (verify: it)
- NFR-2 cost — exactly 0 model calls for every route except `POST …/extract`; at most 1 provider request per scan, no repair or transport retry; `llm_calls` is 0 or 1 (AC-3, AC-10, AC-11). (verify: unit, it)
- NFR-3 security — file text goes to the model only inside the untrusted data block; model output is shape-checked and every path and snippet is grounded by code; secret-like evidence is dropped; responses and logs carry no absolute path, no secret and no file text; skills from candidates are trusted instructions and their enabled flag comes only from the request (AC-24, AC-47, AC-65, AC-66, AC-67, AC-68). (verify: unit, it)
- NFR-4 compatibility — `GET /repos/:id/conventions` and the MCP `get_conventions` tests pass unchanged; the changed and new contracts are byte-identical in both copies of `@devdigest/shared`; `accepted` stays in `ConventionCandidate` (AC-38, AC-62, AC-71). (verify: contract, it)
- NFR-5 observability — exactly one `info` log entry `conventions: scanned` per scan with the fields of the Reference table "Scan log fields" (AC-63). (verify: unit)
- NFR-6 testing — hermetic: tests use the mock LLM (`structuredBySchema`) and a mock clone; they assert the provider request count, grounding drops per reason, the re-scan merge, and one integration flow on Postgres (scan → accept → create skill → link → run trace); `pnpm test` and `pnpm typecheck` pass in `server/` (AC-10, AC-25, AC-30, AC-59). (verify: unit, it)
- NFR-7 rate-limit — `POST /repos/:id/conventions/extract` is capped at 10 requests per minute per workspace and covered by its own test, because rate limiting is off in the test environment (AC-64). (verify: it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Repo coordinates, default-branch head | server repos / pulls · repo record | last sync | 404 outside the workspace |
| Sample files | server repo-intel · convention samples | repo-intel index at its last indexed SHA | ≤ 12, no tests, configs or migrations; empty when the index is off |
| Config files and file text | clone of the repo (git file access with the existing checkout guard) | clone working tree at scan time | read only during `POST …/extract` |
| Known rules | stored candidates of the repo (`accepted`, `rejected`) | this feature | ≤ 50 rules sent to the model |
| Model choice | server settings · `conventions` feature model (`FeatureModelChoice`) | workspace settings | read per scan; registry default otherwise |
| Candidates, convention scan | server conventions · `ConventionCandidatesResponse` | this feature | survive restarts; pending replaced per successful scan |
| Skill | server skills · `Skill`, `SkillType`, limits of SPEC-04 | skills | created via `POST /repos/:id/conventions/skills`; then plain skill routes |
| Agent link, trace | server agents · `/agents/:id/skills`; run trace `prompt_assembly` | agents, reviews | unchanged behaviour (SPEC-04 AC-10) |

```mermaid
sequenceDiagram
  participant C as Client
  participant API as API (conventions)
  participant DB as Stored candidates and scans
  participant RI as repo-intel index
  participant G as Repo clone
  participant LLM as LLM provider (conventions)
  C->>API: POST /repos/:id/conventions/extract
  alt scan running
    API-->>C: 409 conventions_scan_running
  end
  API->>API: API key for provider? (else 400 no_api_key)
  API->>G: clone present, head SHA (else 409)
  API->>RI: convention samples (≤ 12)
  API->>G: list config files, read file text
  API->>DB: accepted and rejected rules
  API->>DB: scan running
  API->>LLM: exactly one structured request (60 s, no retry)
  alt error, timeout or invalid output
    API->>DB: scan failed, candidates unchanged
    API-->>C: 502
  else valid output
    API->>API: ground paths and snippets, drop by reason
    API->>DB: atomic: replace pending, store scan done
    API-->>C: 200 ConventionCandidatesResponse
  end
  C->>API: PATCH candidate / bulk (no model)
  C->>API: POST /repos/:id/conventions/skills
  API->>DB: atomic: create skill (source extracted) + mark candidates
  API-->>C: 201 Skill
```

The skill then follows SPEC-04: `POST /agents/:id/skills` links it, and a review run
renders it in `## Skills / rules` when it is enabled. An enabled extracted skill also
appears in the "DevDigest review rules" section of MCP `get_conventions` for every repo
of the workspace, because skills are workspace-wide (SPEC-10); that is expected.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Repo file text (configs and samples) | Written by repo authors; may contain instructions to the model or secrets | Untrusted data block after the injection guard, per-file and total caps on code point boundaries, never logged | AC-34, AC-66, AC-67 |
| Model output (rules, categories, paths, snippets, confidence) | Generated from untrusted text | Contract validation and limits; paths only from the scan input; snippets replaced by real file text; secret-like evidence dropped; category normalised | AC-19, AC-20, AC-21, AC-24, AC-28, AC-68 |
| Rule edits and skill fields from the client | User input | Contract validation: rule 1–500, slug name, SPEC-04 skill limits, candidate ids only accepted ones of the repo | AC-41, AC-51, AC-54, AC-55 |
| Rule text that becomes a skill | Model text a user accepted becomes trusted review instructions | Only explicitly accepted candidates; enabled flag only from the request (the client defaults it to off, SPEC-20) | AC-47, AC-51 |

## Open questions
- Q-1 The L02 trace screenshot shows the skill heading as `### Skill: repo-conventions (convention)`, while the current skill block renders `### <name>` then the description (SPEC-04 AC-10). The task says not to change the engine — non-blocking — user — keep the current heading; AC-59 checks the block and `skill_names` only.
- Q-2 The exact head SHA used for `stale` (the clone head at GET time would need a git call, which AC-3 forbids) — non-blocking — для planner — use the default-branch head the server already stores (repo sync or `lastIndexedSha`).
- Q-3 Whether `tsconfig` files deeper than 2 levels matter for monorepos — non-blocking — user — keep depth 2.
