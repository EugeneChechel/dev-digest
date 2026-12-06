# Spec: Onboarding Generator (server)
Spec ID: SPEC-15
Status: implemented
Supersedes: —
Milestone: M5 · Related: SPEC-16 ([specs/client/M5-onboarding-generator.md](../client/M5-onboarding-generator.md)), SPEC-11 ([specs/server/M4-blast-radius.md](M4-blast-radius.md)), SPEC-13 ([specs/server/M5-project-context.md](M5-project-context.md)) · Design: `screen_tour_context.jsx` (artboards "Onboarding Tour (N5)", "Onboarding Tour · empty")
Revision: R2 · 2026-12-06 · code review CR-21: unreadable index snapshot gets its own skeleton/failure reason with a Retry action, not index_failed → Resync

## Problem and user
A developer who is new to a codebase connected to DevDigest has no guided way in.
The repo-intel index already knows the file ranks, the import graph, endpoints and
crons, but nothing turns those facts into a tour. The product has an unused
onboarding tour contract with free-form sections, a stored-tour table that nothing
writes, and an `onboarding` feature model that nothing calls. The index also does
not know how to run the project: it never reads the root `package.json`, the
lockfile, Docker Compose, `.env.example`, the `Makefile` or the README.

With this feature the repo-intel indexer also records repo-level facts (package
manager, scripts, Compose services, env key names, Makefile targets, languages,
a README excerpt). On request, the tour generator builds an onboarding tour of five
fixed sections from the repo-intel index alone: Architecture overview, Critical
paths, How to run locally, Guided reading path and First tasks. Every list, its
order and the architecture diagram are deterministic; exactly one structured model
call writes the narrative, one line per file and up to three first tasks. When the
index is unusable, the API key is missing or the model call fails, the tour is a
deterministic skeleton tour with an honest status and reason. The API stores the
latest tour per repo, serves it without a model call and logs the number of model
calls, tokens and cost of every generation.

```mermaid
flowchart LR
  idx[Index or Resync] --> facts[repo-intel index + repo-level facts]
  user[Generate / Regenerate] --> gen[Tour generator]
  facts --> gen
  gen --> check{Index usable and API key present?}
  check -- no --> skel[Skeleton tour, 0 model calls]
  check -- yes --> call[One structured model call]
  call -- valid --> tour[Full or partial tour]
  call -- error or invalid --> skel2[Skeleton tour, 1 model call]
  tour --> store[Stored latest tour]
  skel --> store
  skel2 --> store
  store --> view[GET: no model call]
```

### Clarifications
The six clarification categories of the analysis, each closed by a user decision:

| Category | Decision (analysis ref.) | Where in this spec |
|---|---|---|
| K-1 What "onboarding" means in DevDigest | A per-repo tour for a developer new to the codebase, five fixed sections in the order of the requirements, separate from the add-repo wizard; up to 3 first tasks with a grounded scope (Q-1, Q-11) | G-1, NG-1, AC-41, AC-49, AC-53, AC-54 |
| K-2 A very large repo | Generate from the bounded index and call it `partial` ("N of M source files"), index status semantics unchanged; prompt budget 6,000 input / 2,500 output tokens with deterministic truncation by rank (Q-4, Q-3) | AC-10, AC-46, AC-47, AC-48, AC-62, NG-4 |
| K-3 What to show without a full clone or with a degraded index | Facts only from the repo-intel index, so a missing clone does not matter; a deterministic skeleton tour with reason and one recovery action otherwise (Q-2, Q-5) | AC-30, AC-31, AC-57 … AC-67, AC-76, Reference "Status and reasons", "Skeleton content" |
| K-4 Fact sources, determinism, ranking, grounding | Repo-level facts in the index; `rank = PageRank × (1 + hotness)` with hotness 0 in M5; deterministic diagram, reading path top 10, critical paths ≤ 6; model text grounded in the facts; README excerpt as untrusted fact; independent of Project Context (Q-2, Q-3, Q-9, Q-10, Q-12) | AC-1 … AC-9, AC-32 … AC-42, AC-50 … AC-52, AC-69 |
| K-5 Tour lifecycle | Latest tour stored per repo; GET never calls the model; generation is a background job (202 + `generating`, polling), one per repo at a time; stale on index move or generator change; a failed Regenerate keeps the previous tour; no history; Copy as Markdown instead of Share link is client-only (Q-6, Q-8, Q-13) | AC-13 … AC-29, NG-2, SPEC-16 |
| K-6 Cost, reliability, observability | At most 1 provider request per generation, no retry or repair; `llm_calls` 0 or 1 in the metadata and the log; one log line per generation with tokens and cost (Q-7, Q-14) | AC-43, AC-44, AC-71 … AC-75, NFR-4, NFR-7 |

## Goals / Non-goals
**Goals**
- G-1 Build an onboarding tour of a repo with five fixed sections from the repo-intel index, with deterministic lists, order and diagram.
- G-2 Record repo-level facts (package manager, scripts, Compose services, env key names, Makefile targets, languages, README excerpt) in the repo-intel index, so the tour needs no clone.
- G-3 Use exactly one structured model call per generation for the text, grounded in the facts, and fall back to a deterministic skeleton tour with an honest status when the index, the key or the call fails.
- G-4 Store the latest tour per repo, serve it without a model call, generate it as a background job one at a time per repo, and mark it stale when the index moves.
- G-5 Make every generation's model calls, tokens and cost visible in the tour metadata and in one log line.

**Non-goals**
- NG-1 The first-run add-repo wizard (`/onboarding` in the client); it stays unchanged.
- NG-2 Tour history: only the latest tour per repo is stored.
- NG-3 Hotness from commit history or from synced PRs; in M5 hotness is 0 and the rank is the import-graph PageRank.
- NG-4 Changing which files the repo-intel indexer selects in a large repo, or a tour of one sub-folder or monorepo package.
- NG-5 Per-package scripts of a monorepo; only the root `package.json` is read.
- NG-6 A model-written architecture diagram.
- NG-7 An MCP tool for the tour.
- NG-8 Running any command from the tour; commands are shown, never executed.
- NG-9 Using Project Context documents in the tour.
- NG-10 Any retry or repair request to the model.

## User stories
- US-1 As a developer new to a codebase, I want the tour to know how to run the project, so that I can start it locally without reading every config file. (G-2 → AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-8, AC-9, AC-12, AC-39, AC-40)
- US-2 As a developer new to a codebase, I want five fixed sections built from real index facts, so that I can trust the files and order I am told to read. (G-1 → AC-30, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-41, AC-51, AC-69)
- US-3 As a developer new to a codebase, I want a short narrative, one reason per file and a few first tasks, so that I understand why each file matters and where to start. (G-3 → AC-43, AC-45, AC-49, AC-50, AC-52, AC-53, AC-54, AC-66)
- US-4 As a developer new to a codebase, I want an honest skeleton tour when the index, key or model is not usable, so that I still get the facts and know what to fix. (G-3 → AC-55, AC-56, AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63, AC-64, AC-65, AC-67, AC-68, AC-76)
- US-5 As a workspace user, I want the tour stored and generated in the background, so that opening the page is free and leaving it does not lose the generation. (G-4 → AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-23)
- US-6 As a workspace user, I want a failed Regenerate to keep my previous tour and say why, so that I never lose a good tour to a bad call. (G-4 → AC-20, AC-21, AC-22, AC-77, AC-78)
- US-7 As a workspace user, I want to know when the tour no longer matches the index, so that I regenerate it only when needed. (G-4 → AC-24, AC-25, AC-26)
- US-8 As a workspace user running a demo, I want each generation's model calls, tokens and cost in the tour and the log, so that I can prove there is one call and what it cost. (G-5 → AC-71, AC-72, AC-73, AC-74, AC-75)

## Acceptance criteria (EARS)
Generation state of one repo (the stored tour is kept across these states):

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Generating : POST onboarding (202)
  Generating --> Generating : POST again (same generation, 202)
  Generating --> Idle : full or partial tour stored
  Generating --> Idle : skeleton stored (no full or partial tour before)
  Generating --> Failed : skeleton outcome, previous full or partial tour kept
  Generating --> Failed : still running after 120 s (generation_timeout)
  Generating --> Failed : index read error (index_unreadable), 0 model calls
  Failed --> Generating : POST onboarding (202)
```

### P1 — Repo-level facts in the repo-intel index
- [x] AC-1 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record the package manager named by the root lockfile (`pnpm`, `npm`, `yarn` or `bun`), or `none` when the root has no such lockfile. (verify: unit)
- [x] AC-2 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record the name and the verbatim command text of every script in the root `package.json`. (verify: unit)
- [x] AC-3 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record the service names of the root Docker Compose file. (verify: unit)
- [x] AC-4 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record only the key names of the root `.env.example` file, without their values. (verify: unit)
- [x] AC-5 The repo-intel indexer shall never read a file named `.env`. (verify: unit)
- [x] AC-6 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record the target names of the root `Makefile`. (verify: unit)
- [x] AC-7 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record the languages of the walked files by file extension, each with its file count. (verify: unit)
- [x] AC-8 WHEN the repo-intel indexer indexes a repo, the repo-intel indexer shall record at most the first 4,096 bytes of the root README as text. (verify: unit)
- [x] AC-9 IF the root holds none of the files read by AC-1 … AC-8, THEN the repo-intel indexer shall record empty repo-level facts. (verify: unit)
- [x] AC-10 The repo-intel indexer shall not change the index status because of repo-level facts: a missing or unreadable root file never makes the index `partial`, `degraded` or `failed`, and a bounded index keeps its current status. (verify: unit)
- [x] AC-11 The API shall keep the repo-level facts with the repo-intel index across server restarts. (verify: it)
- [x] AC-12 WHEN the repo-intel indexer re-indexes a repo (index or Resync), the repo-intel indexer shall replace that repo's previous repo-level facts. (verify: it)

### P1 — Tour routes and lifecycle
- [x] AC-13 WHEN a client calls `GET /repos/:id/onboarding`, the API shall return 200 with the stored onboarding tour (or `tour: null` when none is stored) and the generation state. (verify: it, contract)
- [x] AC-14 The API shall make no model call while it serves `GET /repos/:id/onboarding`. (verify: it)
- [x] AC-15 WHEN a client calls `POST /repos/:id/onboarding` while no generation of that repo is in progress, the API shall start one background generation and return 202 with generation state `generating`. (verify: it)
- [x] AC-16 WHILE a generation of a repo is in progress, WHEN a client calls `POST /repos/:id/onboarding`, the API shall return 202 with the in-progress generation without starting another one. (verify: it)
- [x] AC-17 WHILE a generation of a repo is in progress, `GET /repos/:id/onboarding` shall return generation state `generating` with its start time and the previously stored tour. (verify: it)
- [x] AC-18 WHEN a generation produces a full or partial tour, the API shall replace the stored tour of that repo with it. (verify: it)
- [x] AC-19 WHEN a generation produces a skeleton tour while no tour or a skeleton tour is stored, the API shall store the new skeleton tour. (verify: it)
- [x] AC-20 IF a generation produces a skeleton tour while a full or partial tour is stored, THEN the API shall keep the stored tour unchanged. (verify: it)
- [x] AC-21 WHEN the API keeps the stored tour after a generation, `GET /repos/:id/onboarding` shall report generation state `failed` with that generation's reasons. (verify: it)
- [x] AC-22 IF a generation is still in progress 120 s after it started, THEN the API shall report generation state `failed` with reason `generation_timeout` and store no tour from it. (verify: it)
- [x] AC-23 The API shall keep the stored tour across server restarts. (verify: it)
- [x] AC-24 WHEN the stored tour's `indexed_sha` differs from the repo's last indexed SHA, the API shall return the tour with `stale: true` and stale reason `index_moved`. (verify: it)
- [x] AC-25 WHEN the stored tour was built by a tour generator version other than the current one, the API shall return the tour with `stale: true` and stale reason `generator_changed`. (verify: unit, it)
- [x] AC-26 WHEN the workspace changes the `onboarding` feature model after a generation, the API shall not mark the stored tour stale. (verify: it)
- [x] AC-27 IF the stored tour does not parse against the current `Onboarding` contract, THEN `GET /repos/:id/onboarding` shall return 200 with `tour: null`. (verify: it)
- [x] AC-28 IF the repo is deleted while its generation is in progress, THEN the API shall store nothing for it and end the generation without an `error` log entry. (verify: it)
- [x] AC-29 The API shall return 404 from both onboarding routes when the repo does not exist or belongs to another workspace. (verify: it)

### P1 — Facts, ranking and deterministic sections
- [x] AC-30 The tour generator shall read repo facts only from the repo-intel index and the index state, never from the repo clone. (verify: unit)
- [x] AC-31 WHILE a repo has a repo-intel index but no clone, the tour generator shall apply the same status rules as for a repo with a clone. (verify: it)
- [x] AC-32 The tour generator shall rank files by `rank = PageRank × (1 + hotness)` as stored in the repo-intel index. (verify: unit)
- [x] AC-33 WHILE hotness is 0 for every file of the repo (always in M5), the tour generator shall set `rank_signal: import_graph` in the tour metadata. (verify: unit, contract)
- [x] AC-34 The tour generator shall fill the guided reading section with the 10 highest-ranked indexed files that are not excluded by the Reference table "Excluded from the reading path", sorted by rank descending and then by path ascending. (verify: unit)
- [x] AC-35 The tour generator shall fill the critical paths section with at most 6 indexed files that declare an endpoint or a cron or are entry points, sorted by rank descending and then by path ascending. (verify: unit)
- [x] AC-36 The tour generator shall give every critical path and every reading path file a factual reason from the index, for example `declares 3 endpoints · imported by 12 files` or `#1 by import rank · imported by 12 files`. (verify: unit)
- [x] AC-37 The tour generator shall build the architecture diagram as Mermaid text with the top-level directories of the facts as nodes (at most 20, by summed rank), an edge for each directory pair with at least one import between them, and the Docker Compose services as store nodes. (verify: unit)
- [x] AC-38 The tour generator shall return the architecture diagram also as a list of components and connections. (verify: contract)
- [x] AC-39 The tour generator shall fill the how to run section with the steps of the Reference table "Run steps", in that order, with command text taken verbatim from the repo-level facts. (verify: unit)
- [x] AC-40 IF no run step can be derived from the repo-level facts, THEN the tour generator shall return the how to run section with no steps. (verify: unit)
- [x] AC-41 The tour generator shall return the five sections in the order `architecture_overview`, `critical_paths`, `how_to_run`, `guided_reading`, `first_tasks`. (verify: contract)
- [x] AC-42 The tour generator shall ignore context documents and context attachments. (verify: unit)

### P1 — The model call
- [x] AC-43 WHEN a generation has usable facts and an API key for the provider of the `onboarding` feature model, the tour generator shall make exactly one structured model call with that provider and model. (verify: unit, it)
- [x] AC-44 IF the model call errors, times out after 60 s or returns output that fails validation, THEN the tour generator shall make no further model call in that generation. (verify: unit)
- [x] AC-45 The tour generator shall send every fact to the model inside the untrusted data block. (verify: unit)
- [x] AC-46 The tour generator shall limit the facts sent to the model to 6,000 tokens within the caps of the Reference table "Prompt budget". (verify: unit)
- [x] AC-47 IF the facts exceed the prompt budget, THEN the tour generator shall cut them in the order of the Reference table "Prompt budget" and set `truncated: true` in the tour metadata. (verify: unit)
- [x] AC-48 The tour generator shall request at most 2,500 output tokens from the model. (verify: unit)
- [x] AC-49 The tour generator shall take from the model output only the architecture narrative, one line per critical path, one "why" line per reading path file and at most 3 first tasks. (verify: unit)
- [x] AC-50 WHEN the model output names a critical path or reading path file that is not in the facts, the tour generator shall drop that model item. (verify: unit)
- [x] AC-51 The tour generator shall keep the reading path and critical path selection and order from the ranking, whatever the order of the model output. (verify: unit)
- [x] AC-52 IF a critical path or reading path file has no valid model line, THEN the tour generator shall show its factual reason in place of the model line. (verify: unit)
- [x] AC-53 IF a first task's scope is not an indexed file or a directory that holds indexed files, THEN the tour generator shall drop that task. (verify: unit)
- [x] AC-54 IF a first task's difficulty is not `Low`, `Medium` or `High`, THEN the tour generator shall drop that task. (verify: unit)
- [x] AC-55 IF the model output does not match the tour output shape or exceeds a limit of the Reference table "Model text limits", THEN the tour generator shall produce a skeleton tour with reason `model_output_invalid`. (verify: unit)
- [x] AC-56 IF the model call errors or times out, THEN the tour generator shall produce a skeleton tour with reason `model_failed`. (verify: unit)

### P1 — Status, reasons and skeleton
- [x] AC-57 WHILE repo-intel is turned off on the server, the tour generator shall produce a skeleton tour with reason `flag_off` and make no model call. (verify: unit)
- [x] AC-58 IF the repo has no repo-intel index, THEN the tour generator shall produce a skeleton tour with reason `no_index` and make no model call. (verify: unit)
- [x] AC-59 IF the repo-intel index status is `failed` or `degraded`, THEN the tour generator shall produce a skeleton tour with reason `index_failed` and make no model call. (verify: unit)
- [x] AC-60 IF no API key is set for the provider of the `onboarding` feature model, THEN the tour generator shall produce a skeleton tour with reason `no_api_key` and make no model call. (verify: unit)
- [x] AC-61 WHILE the repo-intel index status is `partial` for a reason other than `no_files`, the tour generator shall mark the tour `partial` with reason `index_partial`. (verify: unit)
- [x] AC-62 WHILE the index holds fewer source files than the repo's total candidate files, the tour generator shall mark the tour `partial` with reason `index_bounded` and both counts in the metadata. (verify: unit)
- [x] AC-63 IF the index holds 0 source files but repo-level facts exist, THEN the tour generator shall mark the tour `partial` with reason `unsupported_language`. (verify: unit)
- [x] AC-64 IF the index holds 0 source files and no repo-level facts, THEN the tour generator shall produce a skeleton tour with reason `unsupported_language` and make no model call. (verify: unit)
- [x] AC-65 IF the repo-intel index was built before repo-level facts existed, THEN the tour generator shall mark the tour `partial` with reason `repo_facts_missing`. (verify: unit, it)
- [x] AC-66 WHEN no reason of the Reference table "Status and reasons" applies and the model output is valid, the tour generator shall mark the tour `full` with no reasons. (verify: unit)
- [x] AC-67 WHEN the tour generator produces a skeleton tour, the tour generator shall fill each section with the content of the Reference table "Skeleton content". (verify: unit)
- [x] AC-68 WHEN the tour generator produces a skeleton tour, the tour generator shall return the first tasks section with no tasks. (verify: unit)
- [x] AC-69 The tour generator shall produce identical deterministic parts (diagram, run steps, critical path and reading path selection and order, skeleton text) for the same index state. (verify: unit)

### P1 — Metadata, cost and log
- [x] AC-70 The API shall return and log only repo-relative paths, never the absolute clone path or a secret. (verify: unit, it)
- [x] AC-71 The API shall return with every tour the metadata of the Reference table "Tour metadata". (verify: contract)
- [x] AC-72 WHEN a generation finishes, the API shall set `llm_calls` to 1 if the generation sent a request to the model provider, and to 0 otherwise. (verify: unit)
- [x] AC-73 IF the price of the model is unknown, THEN the API shall set `cost_usd: null`. (verify: unit)
- [x] AC-74 WHEN a generation ends with any `outcome` of the Reference table "Generation log fields", the API shall write exactly one `info` server log entry `onboarding: generated` with the fields of that table. (verify: unit)
- [x] AC-75 IF a generation ends without its result being applied (the repo was deleted, the generation ended more than 120 s after it started, a newer generation of the same repo replaced it, or the repo-intel index could not be read), THEN the API shall log it with `outcome: discarded`. (verify: unit, it)

### P1 — Status and reasons: repos without JavaScript or TypeScript
- [x] AC-76 IF the repo-intel index is `partial` only because the indexer found no source files (index reason `no_files`), THEN the tour generator shall not add reason `index_partial` to the tour. (verify: unit)

### P1 — Unreadable index during a generation
- [x] AC-77 IF reading the repo-intel index of the repo fails during a generation, THEN the API shall report generation state `failed` with reason `index_unreadable` and store no tour from that generation. (verify: unit, it)
- [x] AC-78 IF reading the repo-intel index of the repo fails during a generation, THEN the tour generator shall make no model call in that generation. (verify: unit)

### Reference
**Status and reasons** (first matching rows decide; `partial` reasons add up):

| Condition | Model calls | Tour status | Reason | AC |
|---|---|---|---|---|
| repo-intel turned off | 0 | `skeleton` | `flag_off` | AC-57 |
| no repo-intel index | 0 | `skeleton` | `no_index` | AC-58 |
| index `failed` or `degraded` | 0 | `skeleton` | `index_failed` | AC-59 |
| 0 indexed source files, no repo-level facts | 0 | `skeleton` | `unsupported_language` | AC-64 |
| no API key for the feature model provider | 0 | `skeleton` | `no_api_key` | AC-60 |
| model call error or 60 s timeout | 1 | `skeleton` | `model_failed` | AC-56 |
| model output invalid | 1 | `skeleton` | `model_output_invalid` | AC-55 |
| index `partial` for a reason other than `no_files` | 1 | `partial` | `index_partial` | AC-61, AC-76 |
| indexed files < total candidate files | 1 | `partial` | `index_bounded` | AC-62 |
| 0 indexed source files, repo-level facts exist | 1 | `partial` | `unsupported_language` | AC-63 |
| index built before repo-level facts | 1 | `partial` | `repo_facts_missing` | AC-65 |
| none of the above | 1 | `full` | — | AC-66 |

Generation-level reasons (the generation stores no tour and the stored tour, full, partial or
skeleton, stays unchanged; reported only in the generation state and the log, never in tour
metadata): `generation_timeout` (AC-22) and `index_unreadable` (AC-77, AC-78).

`index_failed` comes only from the index status (`failed` or `degraded`, AC-59), which a Resync
can heal. `index_unreadable` means the index could not be read during the generation, for
example after a brief database error; the index itself may be healthy, so the recovery is a new
generation (Retry), not a Resync.

An index that is `partial` only with index reason `no_files` (a repo without JavaScript
or TypeScript files) matches the `unsupported_language` rows, never the `index_partial`
row, so the tour offers no Resync for it (AC-63, AC-64, AC-76).

**Excluded from the reading path**: test files and test folders, mocks and fixtures,
type declaration files, configuration files (lint, format, test runner and build
configs), and database migrations folders.

**Run steps** (a step appears only when its fact exists):

| # | Step | Command | From |
|---|---|---|---|
| 1 | Install | `<pm> install` | package manager (not `none`) |
| 2 | Environment | `cp .env.example .env`, followed by the key names to set | `.env.example` key names |
| 3 | Services | `docker compose up -d`, followed by the service names | Compose services |
| 4 | Run | `<pm> run dev`, else `<pm> run start`; without a package manager, `make dev`, else `make run`, else `make start` | root scripts, Makefile targets |

**Prompt budget** (total input facts ≤ 6,000 tokens; output ≤ 2,500 tokens):

| Fact | Cap | Cut order when the total is exceeded |
|---|---|---|
| Ranked files (path, rank, imported-by count) | top 40 by rank | 3 — drop from the lowest rank up |
| Endpoints and crons | 50, by rank of their file | 2 — drop from the lowest rank up |
| Root scripts | 20, by name | — |
| Top-level directories | 20, by summed rank | — |
| Repo map | 1,500 tokens | 1 — shorten from the end |
| README excerpt | 4,096 bytes | 4 — shorten from the end |
| Package manager, Compose services, env key names, Makefile targets, languages | as recorded | — |

**Model text limits** (any breach → `model_output_invalid`): architecture narrative ≤ 2,000 characters; each critical path line and reading path "why" ≤ 200 characters; first task title ≤ 100 characters; first task description ≤ 400 characters.

**Skeleton content** (no model text; a section whose facts are unavailable is empty):

| Section | Content |
|---|---|
| Architecture overview | No narrative; a fact list (languages with counts, package manager, top-level directories, entry points) and the deterministic diagram |
| Critical paths | The files of AC-35 with their factual reason only |
| How to run | The run steps of AC-39 |
| Guided reading path | The files of AC-34 with their factual reason only |
| First tasks | No tasks (AC-68) |

**Tour metadata**: `status` (`full` · `partial` · `skeleton`), `reasons[]`, `generated_at`,
`indexed_sha`, `generator_version`, `files_indexed`, `files_total`, `rank_signal`, `truncated`,
`provider`, `model`, `llm_calls` (0 · 1), `tokens_in`, `tokens_out`, `cost_usd` (number · null).
Response level: `stale`, `stale_reasons[]` (`index_moved` · `generator_changed`) and the
generation state `{ state: idle · generating · failed, started_at, reasons[] }`.

**Generation log fields**: `repoId`, `status`, `reasons`, `outcome` (`stored` · `kept_previous` · `discarded`),
`llmCalls`, `provider`, `model`, `tokensIn`, `tokensOut`, `costUsd`, `durationMs`, `indexedSha`,
`factsTokens`, `truncated`. For a `discarded` generation that ended with a generation-level
reason, `reasons` holds that reason (`generation_timeout` or `index_unreadable`).

| `outcome` | Meaning | AC |
|---|---|---|
| `stored` | The generation's tour replaced the stored tour | AC-18, AC-19 |
| `kept_previous` | The generation produced a skeleton tour and the stored full or partial tour stays | AC-20, AC-21 |
| `discarded` | The generation's result was not applied: the repo was deleted, the generation ended more than 120 s after it started, a newer generation of the same repo replaced it, or the repo-intel index could not be read | AC-22, AC-28, AC-75, AC-77 |

Every generation that ends writes exactly one entry (AC-74). A generation stopped by a
server restart does not end in the process and writes no entry; its state reports
`generation_timeout` (AC-22, EC-12).

## Edge cases
- EC-1 A repo with 12,450 source files and an index bounded at 5,000 → tour `partial` with `index_bounded` and both counts; index status unchanged (→ AC-10, AC-62).
- EC-2 Repo intelligence turned off, no index, or a `failed` / `degraded` index → skeleton tour, 0 model calls (→ AC-57, AC-58, AC-59).
- EC-3 Index present, clone deleted → tour built from the index as usual (→ AC-30, AC-31).
- EC-4 Index `partial` → `partial` tour with `index_partial`; Refresh does not heal it, only Resync (→ AC-61).
- EC-5 A Python or Go repo with 0 indexed source files (index `partial` with index reason `no_files`) → `partial` with `unsupported_language` only and run steps from the manifests, or a skeleton when there are none; no `index_partial`, so no Resync is offered (→ AC-63, AC-64, AC-76).
- EC-6 Index built before this feature → `partial` with `repo_facts_missing` until Resync (→ AC-65, AC-12).
- EC-7 No lockfile, scripts, Compose or Makefile → how to run has no steps (→ AC-40).
- EC-8 A script holds a dangerous command such as `curl … | sh` → shown verbatim, never executed (→ AC-39, NG-8).
- EC-9 `.env.example` holds real-looking values → only key names are recorded; `.env` is never read (→ AC-4, AC-5).
- EC-10 Monorepo with many `package.json` files → only the root one is read (→ AC-2, NG-5).
- EC-11 Double-click on Generate, or Generate in two tabs → one generation, both get 202 with it (→ AC-16).
- EC-12 Server restart during a generation → the generation reports `failed` with `generation_timeout` after 120 s (→ AC-22).
- EC-13 Repo deleted during a generation → nothing stored, no error, one `info` log entry with `outcome: discarded` (→ AC-28, AC-75).
- EC-14 Resync during a generation → the tour records the SHA it read and becomes stale afterwards (→ AC-24).
- EC-15 Feature model changed after a generation → tour not stale; the metadata names the model that built it (→ AC-26, AC-71).
- EC-16 Regenerate fails while a full tour is stored → the full tour stays and the generation reports `failed` (→ AC-20, AC-21).
- EC-17 No API key → skeleton `no_api_key`, 0 model calls (→ AC-60).
- EC-18 Model returns invalid JSON or too-long text → skeleton `model_output_invalid`, no second request (→ AC-55, AC-44).
- EC-19 Model names a file that is not in the facts, or reorders the reading path → item dropped, rank order kept (→ AC-50, AC-51).
- EC-20 Model returns a first task with a made-up scope or difficulty → that task is dropped (→ AC-53, AC-54).
- EC-21 Facts exceed 6,000 tokens → cut by the budget order, `truncated: true` (→ AC-47).
- EC-22 Model price unknown → `cost_usd: null` (→ AC-73).
- EC-23 Stored tour from an older format → `tour: null`, no 500 (→ AC-27).
- EC-24 Repo of another workspace → 404 (→ AC-29).
- EC-25 Repo has attached context documents → the tour ignores them (→ AC-42, NG-9).
- EC-26 Reading the repo-intel index fails during a generation (for example a brief database error) while the index status is healthy → generation `failed` with `index_unreadable`, not `index_failed`; 0 model calls; the stored tour stays; one `info` log entry with `outcome: discarded` and `reasons: [index_unreadable]` (→ AC-77, AC-78, AC-75).

## Non-functional requirements
- NFR-1 performance — `GET /repos/:id/onboarding` responds within 300 ms at p95 on a local database, with no model call (AC-14) (verify: it, manual)
- NFR-2 performance — collecting the facts for a 5,000-file index takes at most 2 s; the model call times out after 60 s and a whole generation ends within 120 s (AC-22, AC-44) (verify: unit, manual)
- NFR-3 performance — recording repo-level facts adds no network call to indexing and reads at most the root files named in AC-1 … AC-8 besides the existing walk (verify: unit)
- NFR-4 cost — 0 model calls per view; at most 1 model provider request per generation; input facts ≤ 6,000 tokens and output ≤ 2,500 tokens (AC-14, AC-43, AC-44, AC-46, AC-48) (verify: unit, it)
- NFR-5 security — facts reach the model only inside the untrusted data block, `.env` is never read, only `.env.example` key names are kept, and responses and logs carry no absolute path or secret (AC-4, AC-5, AC-45, AC-70) (verify: unit)
- NFR-6 compatibility — consumers of the index state and blast radius see no change; a stored tour in an old format returns `tour: null`; an index built before this feature yields `repo_facts_missing`; the extended `Onboarding` contract is identical in both copies of `@devdigest/shared` (AC-10, AC-27, AC-65) (verify: contract, it)
- NFR-7 observability — one `info` log entry `onboarding: generated` per generation that ends, including discarded ones (`outcome: discarded`), with `llmCalls`, tokens, `costUsd` and `durationMs`, and the same values in the tour metadata of `GET`, so the demo reads model calls and cost from the log (AC-71, AC-74, AC-75) (verify: unit)
- NFR-8 testing — every suite is hermetic: a mock model provider and a fixture index, no real LLM or GitHub call; tests count provider requests (1 on the call path including failures, 0 on every skeleton path without a call and on the unreadable-index path) and cover the one-generation-per-repo rule explicitly (AC-16, AC-43, AC-44, AC-78) (verify: unit, it)
- NFR-9 rate-limit — at most 1 generation per repo at a time; further `POST` calls join it (AC-16) (verify: it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Index status, last indexed SHA, files indexed and total | server · repo-intel index state (`GET /repos/:id/index-state`) | repo-intel index | as of the last index or Resync; no model call |
| File ranks, import edges, endpoints, crons, entry points, repo map | server · repo-intel index | repo-intel index | hotness 0 in M5; repo map ≤ 1,500 tokens; no model call |
| Repo-level facts (package manager, scripts, Compose services, env key names, Makefile targets, languages, README excerpt) | server · repo-intel index (new, AC-1 … AC-12) | repo-intel index, recorded from the clone at index time | README ≤ 4,096 bytes; survive restarts; replaced on every index and Resync |
| `onboarding` feature model (provider, model) | server · Feature Models settings | DevDigest DB | default `openrouter` / `deepseek/deepseek-v4-flash` |
| API key of the provider | server · secrets provider | `~/.devdigest/secrets.json`, env fallback | never returned or logged |
| Narrative, lines, first tasks | LLM provider | model output | exactly 1 structured call per generation, no retry or repair; untrusted |
| Stored tour and generation state | server · stored DevDigest data | DevDigest DB | latest tour per repo; removed with the repo |

Communication between the parties:

```mermaid
sequenceDiagram
  autonumber
  participant C as Web client
  participant API as API
  participant Gen as Tour generator (background job)
  participant RI as repo-intel index
  participant DB as DevDigest DB
  participant LLM as LLM provider
  C->>API: POST /repos/:id/onboarding
  alt generation already in progress
    API-->>C: 202 same generation
  else idle or failed
    API->>Gen: start generation
    API-->>C: 202 generating
  end
  Gen->>RI: index state + ranked facts + repo-level facts
  alt index read error
    Gen->>DB: generation failed (index_unreadable), stored tour unchanged, 0 model calls
  else flag off, no index, failed or degraded index, no key
    Gen->>Gen: skeleton tour (0 model calls)
  else facts usable
    Gen->>LLM: one structured call, facts as untrusted data
    alt valid output
      Gen->>Gen: ground paths and scopes, keep rank order
    else error, 60 s timeout or invalid output
      Gen->>Gen: skeleton tour (1 model call)
    end
  end
  Gen->>DB: store tour, or keep the previous full or partial tour
  Gen->>Gen: log onboarding: generated (llmCalls, tokens, cost)
  loop while generating
    C->>API: GET /repos/:id/onboarding
    API->>DB: stored tour + generation state
    API-->>C: tour, stale, generation state
  end
```

Boundary contracts (the meaning is fixed here; exact contract and field names are for the planner, see Open questions):

- `GET /repos/:id/onboarding` → 200 `{ tour: Onboarding | null, stale, stale_reasons[], generation: { state, started_at, reasons[] } }`. Errors: 404.
- `POST /repos/:id/onboarding` (no body) → 202 `{ generation: { state: 'generating', started_at } }`. Errors: 404.
- `generation.reasons[]` holds the tour reasons when a skeleton outcome kept the previous tour (AC-21), or one generation-level reason, `generation_timeout` or `index_unreadable`, which never appears in tour metadata `reasons[]` (AC-22, AC-77).
- `Onboarding` in `@devdigest/shared` (both copies) is extended into five typed sections in fixed order plus the metadata of the Reference table "Tour metadata":
  - `architecture_overview`: `narrative` (Markdown or null), `facts`, `diagram` (Mermaid text), `components[]`, `connections[]`;
  - `critical_paths[]`: `path`, `kind` (`endpoint` · `cron` · `entry_point`), `reason`, `note` (model line or null);
  - `how_to_run[]`: `step`, `command`, `source`;
  - `guided_reading[]`: `position`, `path`, `reason`, `why` (model line or null);
  - `first_tasks[]`: `title`, `scope`, `difficulty` (`Low` · `Medium` · `High`), `description`.
- The existing index state, Resync route and blast radius contracts do not change.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Paths, symbols, endpoints, scripts, Compose services, Makefile targets, README text | Written by anyone who can push to the repo; may hold prompt injection | Inside the untrusted data block of the prompt; size caps; commands shown verbatim, never executed | AC-45, AC-46, AC-8, AC-39 |
| `.env.example` | May hold real values | Key names only; `.env` never read | AC-4, AC-5 |
| Model output | Model text is untrusted | Shape and length validation; paths and scopes must be in the facts; rank order kept; invalid output → skeleton | AC-50, AC-51, AC-53, AC-54, AC-55 |
| Number of files in a huge repo | Can exceed any prompt | Bounded index reported as `partial`; prompt budget with truncation | AC-47, AC-62 |
| Repo id | Caller-controlled | Workspace scoping, 404 for foreign ids | AC-29 |
| Response and log content | Could leak local paths or secrets | Repo-relative paths only, no secrets | AC-70 |

## Open questions
- Q-1 Exact contract and field names (`Onboarding` sections and metadata, generation state, reason values), and whether the stored tour keeps the existing stored-tour table — non-blocking — для planner — keep the meaning above; update both copies of `@devdigest/shared`.
- Q-2 Definition of an entry point for critical paths — non-blocking — для planner — reuse the roots that the repo-intel index already uses for critical path chains; otherwise a file that no indexed file imports and that imports at least one indexed file.
- Q-3 Where the tour generator version is set and when it changes — non-blocking — для planner — bump it whenever the section rules, Reference tables or output shape change.
- Q-4 The model text limits (2,000 / 200 / 100 / 400 characters) and the 20-node diagram cap were set by the spec-creator inside the decided output budget — non-blocking — user — confirm or adjust after the first real tours; a 10-node diagram may read better.
- Q-5 Hotness from commit history or merged PRs (NG-3) — non-blocking — user — revisit after M5; the rule `PageRank × (1 + hotness)` already covers it.
- Q-6 Listing monorepo packages (NG-5) — non-blocking — user — consider a list of up to 10 package paths in Architecture facts later.
