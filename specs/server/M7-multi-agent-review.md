# Spec: Multi-Agent Review (server)
Spec ID: SPEC-23
Status: approved
Supersedes: —
Milestone: M7 · Related: SPEC-24 ([specs/client/M7-multi-agent-review.md](../client/M7-multi-agent-review.md)), SPEC-01 ([specs/server/M1-run-cost-badge.md](M1-run-cost-badge.md)), SPEC-10 ([specs/mcp/M4-devdigest-mcp.md](../mcp/M4-devdigest-mcp.md)) · Design: `docs/design/M7-multi-agent-review/`
Revision: R1 · 2026-12-16 · AC-14 keeps cancelled runs cancelled, AC-32 names the first matching group

## Problem and user
A reviewer wants several agents on one PR and one place to compare what they said.
Today `POST /pulls/:id/review` accepts one agent or all enabled agents, never a chosen
set. The runs of one request execute one after another, although each has its own context
and a failure in one does not stop the others. The results are separate runs: nothing
says they belong together, and the stored shape prepared for a multi-agent run is never
written or read. Two agents that flag the same line produce two unrelated findings.

Cancel also does not do what it says. The run is marked `cancelled`, but the cancel
request is forgotten at once, so the agent still calls the model and the finished run
overwrites `cancelled` with `done`.

With this feature the API accepts a set of agents, runs them in parallel, keeps them
as one multi-agent run, groups findings about the same place in the code, says where the
agents disagree, and estimates time and cost from past runs. Cancel stops the spending
that has not started yet.

```mermaid
flowchart LR
  pick[Reviewer picks agents] --> est[Estimates from past runs]
  est --> start[POST review with agentIds]
  start --> many{Two or more agents?}
  many -- no --> single[Ordinary run]
  many -- yes --> multi[Multi-agent run]
  multi --> par[Agents run in parallel]
  par --> settled[Every run settled]
  settled --> groups[Finding groups and disagreements]
```

## Goals / Non-goals
**Goals**
- G-1 Run any chosen set of agents on a PR with one request, in parallel.
- G-2 Keep the runs of one request together as a multi-agent run that can be read later.
- G-3 Show which agents flagged the same place and where they disagree, with each finding still attributed to its agent.
- G-4 Give a time and cost estimate per agent before the run.
- G-5 Make Cancel stop model calls that have not started.

**Non-goals**
- NG-1 Persistent Memory, the `learn` finding action and Per-Agent Stats.
- NG-2 Compose Review, replies to the PR author and any change to the CI runner.
- NG-3 New trace content: dropped findings stay lines of the log, cost stays one number per run, and the memory and specs blocks stay as the run executor fills them today.
- NG-4 Interrupting a model call that is already in progress.
- NG-5 Comparing findings by meaning with a model. Similar titles and equal categories are the only signals.
- NG-6 Grouping runs created before this feature into multi-agent runs.
- NG-7 Adjusting estimates to the size of the diff.
- NG-8 Workspace checks on the existing `/runs/:id/trace`, `/runs/:id/events` and `/runs/:id/cancel` routes (separate task).
- NG-9 Resuming a run after the API restarts.

## User stories
- US-1 As a reviewer, I want to start a chosen set of agents with one request, so that I run exactly the reviewers this PR needs. (G-1, G-2 → AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9)
- US-2 As a reviewer, I want the agents to work in parallel and independently, so that I wait for the slowest agent and not for the sum. (G-1 → AC-10, AC-11, AC-12, AC-13, AC-14)
- US-3 As a reviewer, I want Cancel to stop an agent, so that a wrong click does not cost a full review. (G-5 → AC-15, AC-16, AC-17, AC-18)
- US-4 As a reviewer, I want to open a multi-agent run while it runs and after it ends, so that I can compare agents at any time. (G-2 → AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-45)
- US-5 As a reviewer, I want findings about the same place grouped with every agent's verdict, so that duplicates stop being noise and disagreements are visible. (G-3 → AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40)
- US-6 As a reviewer, I want an estimate per agent, so that I know the likely time and cost before I run. (G-4 → AC-41, AC-42, AC-43, AC-44)

## Acceptance criteria (EARS)
States of one run. A multi-agent run is `running` while any of its runs is `running`,
otherwise `done`.

```mermaid
stateDiagram-v2
  [*] --> running : request accepted
  running --> done : review stored
  running --> failed : error, or API restart
  running --> cancelled : Cancel
  done --> [*]
  failed --> [*]
  cancelled --> [*]
```

### P1 — Starting a set of agents
- [ ] AC-1 WHEN `POST /pulls/:id/review` receives `agentIds` with 1 to 10 distinct agents of the workspace, the API shall create one run per listed agent, in list order. (verify: it)
- [ ] AC-2 WHEN a review request resolves to two or more agents, the API shall create one multi-agent run that holds all runs of the request. (verify: it)
- [ ] AC-3 WHEN a review request creates a multi-agent run, the API shall return its id in `multi_agent_run_id` of `ReviewRunResponse` before any review finishes. (verify: it)
- [ ] AC-4 WHEN a review request resolves to one agent, the API shall create an ordinary run and return `multi_agent_run_id: null`. (verify: it)
- [ ] AC-5 IF `agentIds` is empty, has a duplicate or has more than 10 entries, THEN the API shall return 422 `validation_error`. (verify: it)
- [ ] AC-6 IF `agentIds` is sent together with `agentId` or `all`, THEN the API shall return 422 `validation_error`. (verify: it)
- [ ] AC-7 IF `agentIds` names an agent that does not exist in the caller's workspace, THEN the API shall return 404 `not_found`. (verify: it)
- [ ] AC-8 IF a review request is rejected, or storing any of its runs fails, THEN the API shall leave no run and no multi-agent run of that request stored. (verify: it)
- [ ] AC-9 WHEN `agentIds` names a disabled agent, the API shall run it like an enabled one. (verify: it)

### P1 — Parallel execution
- [ ] AC-10 WHILE a request has runs that have not started their review, the run executor shall keep up to 10 reviews of that request in progress at the same time. (verify: unit)
- [ ] AC-11 WHILE 10 reviews of a request are in progress, the run executor shall start no further review of that request. (verify: unit)
- [ ] AC-12 The run executor shall load the diff and prepare the intent once per request, before the first agent review starts. (verify: unit)
- [ ] AC-13 IF one agent's review fails, THEN the run executor shall complete the other runs of the request as if it had not failed. (verify: unit)
- [ ] AC-14 IF loading the diff fails, THEN the run executor shall mark every run of the request that is still `running` `failed` with the same reason. (verify: unit)

### P1 — Cancel
- [ ] AC-15 WHEN a run is cancelled before its first review model call, the run executor shall make no review model call for that run. (verify: unit)
- [ ] AC-16 WHEN a run is cancelled between two of its review model calls, the run executor shall make no further model call for that run. (verify: unit)
- [ ] AC-17 IF a run was cancelled while its model call was in progress, THEN the run executor shall keep the run `cancelled` and store no review for it when the call returns. (verify: it)
- [ ] AC-18 WHEN `POST /runs/:id/cancel` names a run that is already `done`, `failed` or `cancelled`, the API shall leave its status unchanged. (verify: it)

### P1 — Reading a multi-agent run
- [ ] AC-19 WHEN a client calls `GET /multi-agent-runs/:id`, the API shall return a `MultiAgentRun` with one column per stored run, in launch order. (verify: it)
- [ ] AC-20 The API shall return in each column the run's id, status `running`, `done`, `failed` or `cancelled`, verdict, score, summary, duration, cost and error text, with `null` for each unknown value. (verify: contract)
- [ ] AC-21 The API shall return in each column the findings of that run only, with severity, category, title, file, start and end line, rationale, suggestion, confidence, accept and dismiss times and linked eval case id. (verify: it)
- [ ] AC-22 The API shall return the agent name and model each column was launched with, also after the agent is renamed, reconfigured or deleted. (verify: it)
- [ ] AC-23 The API shall return the total duration as the longest known column duration. (verify: unit)
- [ ] AC-24 The API shall return the total cost as the sum of the known column costs, or `null` when none is known. (verify: unit)
- [ ] AC-25 WHILE any settled column has an unknown cost, the API shall return `cost_incomplete: true`. (verify: unit)
- [ ] AC-26 The API shall return the PR head SHA the multi-agent run was started on. (verify: it)
- [ ] AC-27 WHILE the PR head SHA differs from the recorded one, the API shall return `stale: true`. (verify: it)
- [ ] AC-28 WHEN a client calls `GET /pulls/:id/multi-agent-runs`, the API shall return the 5 newest multi-agent runs of that PR, newest first, each with id, start time, status, agent names, total duration and total cost. (verify: it)
- [ ] AC-29 IF the PR or multi-agent run does not exist in the caller's workspace, THEN the two multi-agent read routes shall return 404 `not_found`. (verify: it)
- [ ] AC-30 WHEN a client calls `GET /pulls/:id/runs`, the API shall return on each `RunSummary` the id of its multi-agent run, or `null`. (verify: it)
- [ ] AC-31 WHEN the last run of a multi-agent run is deleted, the API shall delete the multi-agent run. (verify: it)

### P1 — Where agents disagree
- [ ] AC-32 The API shall put a finding of a multi-agent run in the first group that already holds a finding matching it by the shared match rule in the Reference, taking columns in launch order, and in a new group when there is none. (verify: unit)
- [ ] AC-33 The API shall return each group with its file, its line range (lowest start to highest end of its findings) and the title of its strongest finding. (verify: unit)
- [ ] AC-34 The API shall return in each group one take per column, in column order. (verify: unit)
- [ ] AC-35 WHEN an agent has findings in a group, the API shall return as its take the highest severity, the ids of all its findings in the group and a note with at most the first 200 characters of its strongest finding's rationale. (verify: unit)
- [ ] AC-36 WHEN an agent with a stored review has no finding in a group, the API shall return the take `ignored` with an empty note. (verify: unit)
- [ ] AC-37 WHEN a column has no stored review, the API shall return the take `no_result` in every group. (verify: unit)
- [ ] AC-38 The API shall mark a group as a disagreement exactly when, leaving out `no_result` takes, at least one take is `ignored` or two takes have different severities. (verify: unit)
- [ ] AC-39 WHILE a multi-agent run is `running` or has fewer than two columns with a stored review, the API shall return no groups. (verify: unit)
- [ ] AC-40 WHEN an unchanged multi-agent run is read again, the API shall return the same groups in the same order: highest severity first, then file, then start line. (verify: unit)

### P1 — Estimates
- [ ] AC-41 WHEN a client calls `GET /agents/run-estimates`, the API shall return one `AgentRunEstimate` for every agent of the workspace. (verify: it)
- [ ] AC-42 The API shall estimate an agent's duration as the median over its 10 newest `done` runs with its current provider and model, on any PR. (verify: unit)
- [ ] AC-43 The API shall estimate an agent's cost as the median of the known costs of those same runs. (verify: unit)
- [ ] AC-44 IF none of those runs has a known value, THEN the API shall return `null` for that estimate, never `0`. (verify: unit)

### P1 — Trace of every run
- [ ] AC-45 WHEN the run executor stops working on a run that is `done`, `failed` or `cancelled`, it shall have stored a trace with the run's configuration and log, readable through `GET /runs/:id/trace`. (verify: it)

### Reference — shared match rule
The rule already exists in the review engine for comparing several models. It stays the
only copy, and its current results for its current caller do not change.

| Condition | Value |
|---|---|
| File | same path |
| Lines | ranges overlap or are at most 3 lines apart |
| Subject | title word similarity (Jaccard) of at least 0.4, **or** the same category |

All three conditions must hold. A finding joins a group when it matches any finding
already in it. The engine must return every member of a group, not only the strongest.
"Strongest" means highest severity, then highest confidence.

## Edge cases
- EC-1 Two findings of one agent at the same place → one take with the highest severity and both ids (→ AC-35).
- EC-2 Same place, different words and different categories → two groups (→ NG-5).
- EC-3 A finding was dismissed or accepted → it stays in its column and its group; the other agents' findings do not change (→ AC-21, AC-35).
- EC-4 One agent failed, two finished → groups come from the two; the failed one is `no_result` (→ AC-37, AC-38).
- EC-5 Every agent found nothing → no groups (→ AC-32).
- EC-6 `all: true` with more than 10 enabled agents → all run, at most 10 at once; the waiting ones are `running` (→ AC-10, AC-11).
- EC-7 API restarts mid-run → the unfinished runs are `failed` without an error text and the multi-agent run is `done` (→ AC-20, NG-9).
- EC-8 Agent deleted after the run → column keeps its launch name and has no agent id (→ AC-22).
- EC-9 One of two runs deleted → one column stays, no groups (→ AC-31, AC-39).
- EC-10 The PR gets a new commit → `stale: true`; findings keep their lines (→ AC-27).
- EC-11 Agent switched to a model it never ran with → no estimate (→ AC-44).
- EC-12 Cancel arrives during the shared diff or intent step → that run makes no review call, the others continue (→ AC-15, AC-13).
- EC-13 The request is repeated while the first one runs → a second multi-agent run is created; the client warns first (→ AC-2).

## Non-functional requirements
- NFR-1 performance — `POST /pulls/:id/review` returns without waiting for the diff, the intent or any model call (verify: it)
- NFR-2 cost — Estimates, grouping and every read make 0 model calls; a request makes at most 1 intent call for all its agents (→ AC-12) (verify: unit)
- NFR-3 security — The new routes and `agentIds` are limited to the caller's workspace (→ AC-7, AC-29) (verify: it)
- NFR-4 compatibility — Requests with `agentId` or `all: true`, the MCP tool `run_agent_on_pr` and runs stored before this feature keep working; old runs have `multi_agent_run_id: null`; changed contracts are identical in both shared copies (verify: it, contract)
- NFR-5 observability — One log line when a multi-agent run starts (id, PR id, agent count) and one when it settles (id, number of `done`, `failed` and `cancelled` runs, total duration, total cost) (verify: unit)
- NFR-6 testing — Hermetic. Parallel start and cancel are proven with a mock model whose calls are held and released by the test, not with wall-clock time (verify: unit)
- NFR-7 rate-limit — `POST /pulls/:id/review` keeps its limit of 10 requests per minute (verify: it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Chosen agents | client · `agentIds` in `RunRequest` | request body | 1–10 distinct ids |
| Runs, statuses, duration, cost | server · runs of the PR | server DB | a failed or cancelled run has unknown cost (SPEC-01 AC-3) |
| Reviews and findings | review engine output after grounding | server DB | accept and dismiss change only through existing routes |
| Groups and takes | computed on read from stored findings | stored findings | not stored, no model call |
| Estimates | past `done` runs | server DB | no model call; the first run of a request also carries the cost of a fresh intent, so values are approximate |
| Head SHA | PR at launch time | recorded on the multi-agent run | compared with the current PR head on read |

```mermaid
sequenceDiagram
  participant C as client
  participant A as the API
  participant E as the run executor
  participant R as the review engine
  participant L as LLM provider (untrusted output)
  C->>A: POST /pulls/:id/review { agentIds }
  A->>A: store the multi-agent run and all runs together
  A-->>C: runs, multi_agent_run_id
  A-)E: start in background
  E->>E: diff and intent, once
  par one review per agent, at most 10 at once
    E->>R: review
    R->>L: model call(s)
    L-->>R: findings
    R-->>E: grounded findings
    E->>A: store review, trace, status
  end
  loop while running
    C->>A: GET /multi-agent-runs/:id
    A-->>C: columns, no groups yet
  end
  C->>A: GET /multi-agent-runs/:id
  A->>R: group stored findings (no model call)
  A-->>C: columns and groups
```

If the provider is unavailable, the affected runs become `failed` with the reason and the
others continue. Live events, trace and cancel stay on `/runs/:id/events`,
`/runs/:id/trace` and `/runs/:id/cancel`.

Contracts in `@devdigest/shared` (both copies):

| Contract | Change |
|---|---|
| `RunRequest` | optional `agentIds` |
| `ReviewRunResponse`, `RunSummary` | `multi_agent_run_id`, nullish so that older data parses |
| `MultiAgentRun` | adds `status`, `head_sha`, `stale`, `cost_incomplete` |
| `AgentColumn` | adds status `cancelled` and `error`; `agent_id` may be `null` |
| `AgentColumnFinding` | carries the fields in AC-21 |
| `Conflict` | one group: line range instead of one line, and a disagreement flag; agreement groups are returned too |
| `ConflictTake` | adds the run id, finding ids and the verdict `no_result`; `agent_id` may be `null` |
| `AgentRunEstimate` (new) | agent id, duration, cost, number of runs used |
| `MultiAgentRunSummary` (new) | the fields in AC-28 |

`MultiAgentRun` and its parts exist today without any reader or writer, so changing them
breaks nothing.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| `agentIds` | request body | schema and size check, then workspace check | AC-5, AC-6, AC-7 |
| Findings, summary (model output) | a diff can steer the model | returned as data, never put into another prompt; notes cut to 200 characters | AC-21, AC-35 |
| Provider error text | third-party text | returned as data in the column's error field | AC-20 |

## Open questions
- Q-1 The review engine must expose groups with all members, which is a change of its public API — non-blocking — для planner — extend the existing rule so that its current caller keeps its results; no separate spec for the module.
