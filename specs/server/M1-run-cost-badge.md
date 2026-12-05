# Spec: Run Cost Badge (server)
Spec ID: SPEC-01
Status: implemented
Supersedes: —
Milestone: M1 · Related: SPEC-02 ([specs/client/M1-run-cost-badge.md](../client/M1-run-cost-badge.md)) · Design: —

## Problem and user
A user who runs reviewer agents can't see what a review costs. The LLM response
already carries `usage` (OpenRouter `usage.cost`, else tokens × price from
`PriceBook` / `pricing.ts`), and reviewer-core already returns
`ReviewOutcome.costUsd`, but `src/modules/reviews/run-executor.ts` drops it. The
server must persist the cost per run and expose it per run and per PR.

## Goals / Non-goals
**Goals**
- G-1 Persist the USD cost of every reviewer-agent run.
- G-2 Group the runs of one `ReviewService.runReview` call into a round.
- G-3 Expose cost in the GET routes the UI reads, with zero additional model calls.

**Non-goals**
- NG-1 Partial usage of runs that fail mid-review (reviewer-core throws without usage).
- NG-2 Per-agent / per-model cost aggregates (Agent Performance, M8).
- NG-3 Backfilling cost for runs created before the migration.

## User stories
- US-1 As a reviewer, I want each run's cost stored and returned, so that the UI can show what a run cost. (→ AC-1, AC-5, AC-6)
- US-2 As a reviewer, I want the total cost of a PR, so that I know how much I spent on it. (→ AC-7, AC-8)

## Acceptance criteria (EARS)
- [x] AC-1 WHEN a run succeeds, the run executor shall store `ReviewOutcome.costUsd` in `agent_runs.cost_usd` and the same value in `trace.stats.cost_usd` (mock LLM → `0.001`).
- [x] AC-2 IF the run's model has no known price, THEN the run executor shall store `cost_usd = NULL`.
- [x] AC-3 IF a run fails or is cancelled (diff-load failure, per-agent error), THEN the run executor shall store `cost_usd = NULL`.
- [x] AC-4 WHEN `POST /pulls/:id/review` creates runs, the API shall give all of them one shared non-null `round_id`.
- [x] AC-5 WHEN a client calls `GET /pulls/:id/runs`, the API shall return `cost_usd` on each `RunSummary`.
- [x] AC-6 WHEN a client calls `GET /runs/:id/trace`, the API shall return `trace.stats.cost_usd`.
- [x] AC-7 WHEN a client calls `GET /repos/:id/pulls`, the API shall set `PrMeta.cost_usd` to the sum of non-null `cost_usd` over all agent runs of the PR (every round, every agent; with two rounds, the sum of both).
- [x] AC-8 IF no run of a PR has a known cost, THEN the API shall return `PrMeta.cost_usd: null`.
- [x] AC-9 The server shall make no extra LLM call to obtain cost.
- [x] AC-10 The shared contracts shall parse an old trace without `cost_usd` (covered in `test/contracts.test.ts`).

## Edge cases
- EC-1 Unpriced model → `NULL`, never `0` (→ AC-2).
- EC-2 Failed or cancelled run → `NULL` (→ AC-3).
- EC-3 PR without runs → `cost_usd: null` (→ AC-8).
- EC-4 Mix of known and unknown costs → unknown ones skipped in the sum (→ AC-7).
- EC-5 Trace stored before this feature → parses with no `cost_usd` (→ AC-10).
- EC-6 A run that fails mid-review after partial usage → not counted (→ NG-1).

## Non-functional requirements
- NFR-1 cost — Zero additional model calls (→ AC-9).
- NFR-2 testing — Hermetic: mock LLM provider, no real OpenRouter call.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Run cost | reviewer-core `ReviewOutcome.costUsd` from LLM `usage.cost` or tokens × `PriceBook` | LLM response usage | `NULL` = unknown |
| Round | `ReviewService.runReview` call | server | `round_id uuid NULL` on `agent_runs` |
| `agent_runs.cost_usd` | DB, migration `0010_*`, `double precision NULL` | server DB | rows older than the migration stay `NULL` |

Contracts in `@devdigest/shared` (both copies, `server/src/vendor/shared` and
`client/src/vendor/shared`): `RunStats.cost_usd`, `RunSummary.cost_usd`,
`PrMeta.cost_usd` — all `z.number().nullish()` (nullish because older traces lack
the field; `PrMeta.cost_usd` only on the list endpoint, like `score`). The client
(SPEC-02) reads them through `GET /repos/:id/pulls`, `GET /pulls/:id/runs` and
`GET /runs/:id/trace`. The PR total changed on review from "latest round only" to
"all rounds"; `round_id` is still stored for grouping.

## Untrusted inputs
— The feature reads only numbers from the provider's usage and the price book; it
adds no untrusted text.

## Open questions
—
