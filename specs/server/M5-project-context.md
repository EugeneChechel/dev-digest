# Spec: Project Context (server)
Spec ID: SPEC-13
Status: approved
Supersedes: —
Milestone: M5 · Related: SPEC-14 ([specs/client/M5-project-context.md](../client/M5-project-context.md)) · Design: `screen_tour_context.jsx` (artboards "Project Context (N6)", "Project Context · empty"), `screen_trace.jsx` ("Run Trace · completed")

## Problem and user
A workspace user keeps product documents (PRDs, specs, ADRs) as Markdown in the
repo, but review agents never see them: the review engine already accepts a
project context section and the trace already has a "Specs read" field, yet the
run executor always records `specs_read: []` and no route lists or attaches
documents. Today a reviewer agent judges a PR without knowing what the project is
meant to do.

With this feature the API lists every git-tracked `.md` file of the repo clone,
returns its text and token count, and stores attachments of a document to an
agent or a skill. When an agent reviews a PR of that repo, the run executor reads
the attached documents from the clone and adds them to the prompt as untrusted
project context. A document that cannot be used is skipped, and the trace and
run log record why. Nothing here calls a model.

## Goals / Non-goals
**Goals**
- G-1 List the repo's Markdown documents and return one document's text, size and token count.
- G-2 Attach and detach a context document to an agent or a skill, scoped to the document's repo, without a new agent or skill version, and report how many agents use it.
- G-3 Add the attached context documents to the review prompt of every run on a PR of that repo, as untrusted data, within a size limit and a token budget.
- G-4 Skip a document that cannot be used and record the path and reason in the trace and run log.

**Non-goals**
- NG-1 Editing, creating, uploading, renaming or deleting documents. The clone is a read-only mirror that every sync resets, so a local edit would be lost.
- NG-2 Files other than `.md` (`.mdx`, `.txt`, `.rst`, …).
- NG-3 Cross-repo context: a document of repo A never reaches a review of repo B.
- NG-4 Reading a document from the PR head. A PR that changes an attached document is reviewed against the default-branch version from the last clone sync (the document is a baseline).
- NG-5 A coverage score, chunks or embeddings for documents, and the stub `POST /repos/:id/context/reindex` route.
- NG-6 Syncing the clone from the Project Context page; upstream changes arrive through the existing repo Refresh and Resync.
- NG-7 MCP tools for context documents.
- NG-8 Treating context documents as trusted rules; rules stay in skills.

## User stories
- US-1 As a workspace user, I want to see every Markdown document of the repo with its size, so that I can choose which ones matter for review. (G-1 → AC-1, AC-2, AC-4, AC-5)
- US-2 As a workspace user, I want to read a document and its token count before I attach it, so that I know what each prompt will cost. (G-1 → AC-6, AC-9, AC-10, AC-11, AC-12)
- US-3 As a workspace user, I want to attach a document to an agent or a skill, so that the agent reviews PRs with that context. (G-2 → AC-7, AC-8, AC-14, AC-15, AC-16, AC-17, AC-19, AC-20)
- US-4 As a workspace user, I want to detach a document, including one that no longer exists, so that it stops being sent. (G-2 → AC-18, AC-21)
- US-5 As a workspace user, I want to know how many agents use a document, so that I understand the effect of a change before I make it. (G-2 → AC-3, AC-7)
- US-6 As a reviewer, I want each agent run to include the documents attached to it, so that findings take the project's intent into account. (G-3 → AC-22, AC-23, AC-24, AC-25, AC-26, AC-33, AC-34, AC-35)
- US-7 As a reviewer, I want unusable documents skipped with a recorded reason, so that a run never fails because of a document and I can see what was left out. (G-4 → AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-38, AC-39, AC-40, AC-41)
- US-8 As a reviewer, I want the trace to list the included documents with their tokens and the exact text sent, so that I can audit what the model saw. (G-4 → AC-36, AC-37)

## Acceptance criteria (EARS)
Each attached document goes through these states on every agent run:

```mermaid
stateDiagram-v2
  [*] --> Candidate : attached to the agent or an enabled linked skill, PR repo only
  Candidate --> Skipped : clone_unavailable, missing, too_large, unreadable or empty
  Candidate --> Skipped : budget (run total would exceed 30,000 tokens)
  Candidate --> Included : all checks pass
  Included --> [*]
  Skipped --> [*]
```

### P1 — Listing and reading
- [ ] AC-1 WHEN a client calls `GET /repos/:id/context`, the API shall return every git-tracked file of the repo clone whose path ends in `.md`, each with its repo-relative path and size in bytes, sorted by path. (verify: it)
- [ ] AC-2 IF the clone holds more than 2,000 Markdown files, THEN `GET /repos/:id/context` shall return the first 2,000 by path and `truncated: true`. (verify: it)
- [ ] AC-3 The API shall report for each listed document the number of distinct agents that would receive it on their next run of a PR of this repo, counting direct attachments and attachments through linked, globally enabled skills, and ignoring the agent's own enabled flag. (verify: unit, it)
- [ ] AC-4 WHEN a client calls `GET /repos/:id/context`, the API shall return each attached path of this repo that is not in the clone as a missing entry with the agents and skills it is attached to. (verify: it)
- [ ] AC-5 IF the repo has no usable clone, THEN `GET /repos/:id/context` shall return 200 with `clone_available: false`, no files and no missing entries. (verify: it)
- [ ] AC-6 WHEN a client calls `GET /repos/:id/context/file?path=<path>` for a listed path, the API shall return the document's full text, its size in bytes and its token count. (verify: it)
- [ ] AC-7 WHEN the API returns a document, the response shall list every agent of the workspace with: attached directly (yes / no), the names of linked enabled skills the document reaches it through, the agent's total project context tokens for this repo, and the agent's review strategy. (verify: it, contract)
- [ ] AC-8 WHEN the API returns a document, the response shall list every skill of the workspace with: attached (yes / no) and the skill's enabled flag. (verify: it, contract)
- [ ] AC-9 IF `path` is empty, absolute, contains a `..` segment or does not end in `.md`, THEN the Project Context routes shall return 422. (verify: it)
- [ ] AC-10 IF a requested path is not in the current clone listing, THEN `GET /repos/:id/context/file` shall return 404 `context_doc_not_found`. (verify: it)
- [ ] AC-11 IF the requested document is larger than 65,536 bytes, THEN `GET /repos/:id/context/file` shall return 422 `context_doc_too_large` with the size and no text. (verify: it)
- [ ] AC-12 IF the requested document is not valid UTF-8, THEN `GET /repos/:id/context/file` shall return 422 `context_doc_unreadable`. (verify: it)
- [ ] AC-13 The API shall return 404 from every Project Context route when the repo, agent or skill does not exist or belongs to another workspace. (verify: it)

### P1 — Attachments
- [ ] AC-14 WHEN a client calls `PUT /repos/:id/context/attachments` with `{ path, target: 'agent' | 'skill', target_id }` for a listed path, the API shall store the attachment and return 204. (verify: it)
- [ ] AC-15 WHEN a client attaches a document that is already attached to the same target, the API shall return 204 and keep exactly one attachment. (verify: it)
- [ ] AC-16 IF the attach path is not in the current clone listing, THEN `PUT /repos/:id/context/attachments` shall return 404 `context_doc_not_found`. (verify: it)
- [ ] AC-17 IF the attach path is larger than 65,536 bytes, THEN `PUT /repos/:id/context/attachments` shall return 422 `context_doc_too_large`. (verify: it)
- [ ] AC-18 WHEN a client calls `DELETE /repos/:id/context/attachments` with `{ path, target, target_id }`, the API shall remove that attachment if it exists and return 204, also when the path is no longer in the clone. (verify: it)
- [ ] AC-19 WHEN an attachment is added or removed, the API shall not create a new agent version or skill version. (verify: it)
- [ ] AC-20 The API shall keep attachments across server restarts. (verify: it)
- [ ] AC-21 WHEN an agent, a skill or a repo is deleted, the API shall remove every attachment that references it. (verify: it)

### P1 — Project context in the run
- [ ] AC-22 WHEN the run executor starts an agent run on a PR, the run executor shall collect the documents of the PR's repo attached to that agent directly and through its linked, globally enabled skills. (verify: unit, it)
- [ ] AC-23 IF a document is attached to the agent or its skill for a repo other than the PR's repo, THEN the run executor shall leave it out without recording it as skipped. (verify: unit)
- [ ] AC-24 The run executor shall order candidates as: direct attachments by path, then each linked skill in the agent's skill order with its documents by path, keeping only the first occurrence of each path. (verify: unit)
- [ ] AC-25 WHEN a candidate passes every check, the run executor shall add its text, read from the clone's default-branch checkout at run start, to the prompt's project context section. (verify: it)
- [ ] AC-26 The review engine shall place each context document inside the untrusted data block of the prompt, labelled with its repo-relative path with markup characters escaped. (verify: unit)
- [ ] AC-27 IF an attached path does not exist in the clone, THEN the run executor shall skip it with reason `missing` and continue the run. (verify: unit, it)
- [ ] AC-28 IF the clone is unavailable at run start, THEN the run executor shall skip every candidate with reason `clone_unavailable` and continue the run without a project context section. (verify: unit)
- [ ] AC-29 IF a candidate is larger than 65,536 bytes at run start, THEN the run executor shall skip it with reason `too_large`. (verify: unit)
- [ ] AC-30 IF a candidate is not valid UTF-8, THEN the run executor shall skip it with reason `unreadable`. (verify: unit)
- [ ] AC-31 IF a candidate is empty or holds only whitespace, THEN the run executor shall skip it with reason `empty`. (verify: unit)
- [ ] AC-32 IF adding a candidate would make the run's project context total exceed 30,000 tokens, THEN the run executor shall skip it with reason `budget` and evaluate the next candidate. (verify: unit)
- [ ] AC-33 WHILE an agent has repo-intel turned off, the run executor shall still include its context documents. (verify: unit)
- [ ] AC-34 WHEN no candidate is included, the review prompt shall contain no project context section. (verify: unit)
- [ ] AC-35 WHEN attachments change while a run is in progress, the run executor shall keep the document set it read at that run's start. (verify: unit)

### P1 — Trace and log
- [ ] AC-36 WHEN a run finishes, the trace shall list the included document paths in prompt order in `specs_read`, with each document's token count and the run's total project context tokens. (verify: contract, it)
- [ ] AC-37 WHEN a run includes at least one document, `prompt_assembly.specs` shall hold the exact project context text sent to the model. (verify: it)
- [ ] AC-38 WHEN the run executor skips a document, the trace shall record its path and reason (`missing`, `clone_unavailable`, `too_large`, `unreadable`, `empty`, `budget`). (verify: contract, it)
- [ ] AC-39 WHEN a run includes at least one document, the run log shall contain one line `Project context: <N> doc(s) (<T> tokens): <path>, <path>`. (verify: unit)
- [ ] AC-40 WHEN the run executor skips a document, the run log shall contain one line `Skipped project context <path> — <reason>`. (verify: unit)
- [ ] AC-41 WHEN the run executor skips a document, the API shall write one `warn` server log entry with the run id, the path and the reason. (verify: unit)
- [ ] AC-42 The API shall return, log and trace only repo-relative paths and never the absolute path of the clone. (verify: unit, it)

### P2 — Limits
- [ ] AC-43 The API shall allow at most 30 requests per minute to the listing and file routes. (verify: it)
- [ ] AC-44 The API shall allow at most 60 requests per minute to the attach and detach routes. (verify: it)

## Edge cases
- EC-1 Attached document deleted or renamed in the repo (identity is the repo-relative path) → skipped with `missing` on every run, listed as missing until detached (→ AC-4, AC-18, AC-27).
- EC-2 Clone not available or still cloning at run start → all documents skipped with `clone_unavailable`, review continues (→ AC-28).
- EC-3 Clone not available when the page lists documents → `clone_available: false` (→ AC-5).
- EC-4 Document grew over 64 KB after it was attached → skipped with `too_large` (→ AC-29).
- EC-5 Not UTF-8 or empty `.md` → skipped with `unreadable` or `empty` (→ AC-30, AC-31).
- EC-6 Attached documents exceed 30,000 tokens in total → the ones that do not fit are skipped with `budget` (→ AC-32).
- EC-7 Path traversal, absolute path or symlink in `path` → 422 or 404; only listed `.md` paths are read (→ AC-9, AC-10, AC-16).
- EC-8 Same document attached directly and through a skill, or through two skills → included once (→ AC-24).
- EC-9 Skill globally disabled → its documents are not sent and not counted in "used by" (→ AC-3, AC-22).
- EC-10 Agent with repo-intel off → documents still included (→ AC-33).
- EC-11 Attachments changed during a run → the run keeps its start-time set (→ AC-35).
- EC-12 Agent, skill or repo deleted → its attachments are removed and "used by" counts drop (→ AC-21, AC-3).
- EC-13 Repo, agent or skill of another workspace → 404 (→ AC-13).
- EC-14 Agent with documents from repo A reviews a PR of repo B → documents of A are not sent and not recorded (→ AC-23, NG-3).
- EC-15 PR changes an attached document → the default-branch version is sent (→ AC-25, NG-4).
- EC-16 Repeated attach or detach of the same pair → idempotent 204 (→ AC-15, AC-18).
- EC-17 Agent with the `map-reduce` or `auto` strategy → the project context repeats in every per-file model call; the read response exposes the strategy so the client can warn (→ AC-7).
- EC-18 More than 2,000 Markdown files → first 2,000 by path with `truncated: true` (→ AC-2).
- EC-19 Agent without attachments → prompt unchanged (→ AC-34).

## Non-functional requirements
- NFR-1 performance — `GET /repos/:id/context` counts no tokens (size only) and responds within 1 s for 2,000 listed files on a local clone; token counts are computed only for the requested document and for attached documents (verify: manual, unit)
- NFR-2 performance — collecting project context adds no network call to a run; it reads at most the attached documents of the agent from the local clone (verify: unit)
- NFR-3 cost — the Project Context routes and attach / detach make 0 model calls; a run's input tokens grow by exactly the included documents' tokens × the number of model calls in that run (verify: unit, it)
- NFR-4 security — every context document reaches the model only inside the untrusted data block with an escaped path label, and responses carry no absolute paths (AC-26, AC-42) (verify: unit)
- NFR-5 security — only paths from the current clone listing are read, and reads stay inside the clone (AC-9, AC-10, AC-16) (verify: it)
- NFR-6 compatibility — traces stored before this feature (`specs_read: []`, `prompt_assembly.specs` null) still parse, and new trace fields are optional in both copies of `@devdigest/shared` (verify: contract)
- NFR-7 compatibility — for an agent with no attachments the review prompt is byte-identical to the prompt before this feature (AC-34) (verify: unit)
- NFR-8 observability — one run log line per run with included documents and tokens, one run log line and one `warn` server log entry per skipped document (AC-39, AC-40, AC-41) (verify: unit)
- NFR-9 testing — all suites are hermetic: git access through the mock git client with fixture files, no real LLM or GitHub call; rate limits are tested with rate limiting turned on (verify: unit, it)
- NFR-10 rate-limit — listing and file read 30 per minute, attach and detach 60 per minute (AC-43, AC-44) (verify: it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Markdown file list and sizes | server · repo clone (git-tracked files, default branch) | the clone at its last sync | ≤ 2,000 files; refreshed by the repo Refresh / Resync; no model call |
| Document text and token count | server · repo clone | the clone at its last sync | ≤ 65,536 bytes; tokens counted with the same tokenizer as the trace's `skills_tokens`; no model call |
| Attachments (repo, path → agent or skill) | server · stored DevDigest data | DevDigest DB | persist across restarts; no agent or skill version |
| Agents, skills, linked skills and their order, enabled flags, strategy | server · agents and skills data | DevDigest DB | read at run start |
| Project context in the prompt | run executor → review engine (existing project context input) | the clone at run start | untrusted; ≤ 30,000 tokens per run; repeated in every model call of the run |
| Trace fields | `RunTrace.specs_read`, `PromptAssembly.specs` (existing) + included tokens, total tokens and skipped entries (new, optional) | stored trace | both copies of `@devdigest/shared` |

Communication between the parties (the clone is the trust boundary: everything read from it is untrusted):

```mermaid
sequenceDiagram
  autonumber
  participant C as Web client
  participant API as API
  participant DB as DevDigest DB
  participant Clone as Repo clone (read-only)
  participant RE as Run executor
  participant Eng as Review engine
  participant LLM as LLM provider
  C->>API: GET /repos/:id/context
  API->>Clone: list tracked .md files
  API->>DB: read attachments of this repo
  API-->>C: files, missing, clone_available, truncated
  C->>API: PUT or DELETE /repos/:id/context/attachments
  API->>DB: store or remove (no new version)
  API-->>C: 204
  Note over RE: an agent run on a PR starts
  RE->>DB: attachments of the agent and its enabled skills, PR repo only
  alt clone available
    RE->>Clone: read each candidate (default branch)
    Clone-->>RE: text, or missing
  else clone unavailable
    RE->>RE: skip all with clone_unavailable
  end
  RE->>RE: size, UTF-8, empty and budget checks
  RE->>Eng: diff and included documents
  Note over Eng: documents wrapped as untrusted data
  Eng->>LLM: prompt with project context section
  RE->>DB: trace with included, tokens and skipped
```

Boundary contracts (names of new contracts and fields are for the planner, see Open questions; the meaning is fixed here):

- `GET /repos/:id/context` → `{ clone_available, truncated, files: [{ path, size, used_by_agents }], missing: [{ path, agents: [{ id, name }], skills: [{ id, name }] }] }`. Errors: 404 (repo not in workspace), 429.
- `GET /repos/:id/context/file?path=` → `{ path, size, tokens, text, used_by_agents, agents: [{ id, name, attached, via_skills: [name], context_tokens, strategy }], skills: [{ id, name, enabled, attached }] }`. Errors: 404 `context_doc_not_found`, 422 (invalid path), 422 `context_doc_too_large`, 422 `context_doc_unreadable`, 429.
- `PUT` / `DELETE /repos/:id/context/attachments` with `{ path, target: 'agent' | 'skill', target_id }` → 204. Errors: 404 (repo, agent, skill or listed path not found), 422, 429.
- Trace: `specs_read` keeps the included paths; new optional fields carry per-document tokens, the total and the skipped entries `{ path, reason }`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Document text from the clone | Anyone with push access writes it; may contain prompt injection | Untrusted data block in the prompt, never trusted rules; size limit; UTF-8 check | AC-26, AC-29, AC-30, AC-11, AC-12 |
| File paths from the clone | Repo file names can hold quotes, `<`, `>` or Unicode | Escaped in the prompt label; repo-relative only in responses, logs, trace | AC-26, AC-42 |
| `path` query or body field from the client | Caller-controlled; traversal attempts | Format validation, must be in the current listing, reads stay inside the clone | AC-9, AC-10, AC-16 |
| Number of files in the repo | A repo can hold many thousands of `.md` files | Listing capped at 2,000 with `truncated` | AC-2 |
| Repo, agent and skill ids | Caller-controlled | Workspace scoping, 404 for foreign ids | AC-13 |

## Open questions
- Q-1 Exact route and field names (`/context/file`, `/context/attachments`, `used_by_agents`, the new trace fields; extend or replace the unused `SpecFile` and `IndexStatus` stubs) — non-blocking — для planner — keep the meaning in Inputs and provenance; update both copies of `@devdigest/shared`.
- Q-2 Should the listing tell "still cloning" apart from "clone not available"? The repo contract exposes only `clone_path` — non-blocking — для planner — for M5 report one `clone_available` flag; add a cloning state only if the clone job status is cheap to read.
- Q-3 The 64 KB per-document limit and the 30,000-token run budget are fixed for M5 — non-blocking — user — revisit after real use; a per-agent override is out of scope.
