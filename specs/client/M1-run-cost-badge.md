# Spec: Run Cost Badge (client)
Spec ID: SPEC-02
Status: implemented
Supersedes: —
Milestone: M1 · Related: SPEC-01 ([specs/server/M1-run-cost-badge.md](../server/M1-run-cost-badge.md)) · Design: `DevDigest Design (standalone).html` → `CostBadge`, artboard "Pull Requests · Run Review + auto-status + Cost"

## Problem and user
A reviewer can't see what each reviewer run, or all runs of a PR, cost. The
cost should be visible in USD and tokens wherever runs are shown.

## Goals / Non-goals
**Goals**
- G-1 A reusable `RunCostBadge` (`src/components/RunCostBadge/`) with `compact` (`$0.014`) and `full` (`$0.014 · 8.2K→1.3K`, tokens muted) variants, `mono tnum`, i18n tooltip.
- G-2 Shared formatters `formatUsd` and `formatTokenPair` in `src/lib/format.ts` (replacing the drawer's local `formatTokens`).
- G-3 Cost on the PR list, the run timeline, the trace drawer and the verdict banner.

**Non-goals**
- NG-1 Cost in the ReviewRunAccordion header.
- NG-2 Agent Performance / cost dashboards.
- NG-3 An e2e flow (the seed has no `agent_runs`).

## User stories
- US-1 As a reviewer, I want to see the total cost per PR in the PR list, so that I can spot expensive PRs. (→ AC-5)
- US-2 As a reviewer, I want each run's cost and tokens in the timeline, trace and verdict, so that I know what a run cost. (→ AC-6, AC-7, AC-8, AC-9)

## Acceptance criteria (EARS)
- [x] AC-1 The `formatUsd` helper shall format `0.0142 → $0.014`, `0.0013 → $0.0013`, `1.5 → $1.50` and `null → —` (`≥ 1` → 2 dp, `≥ 0.01` → 3 dp, else 4 dp).
- [x] AC-2 The `formatTokenPair` helper shall format `(8200, 1300) → 8.2K→1.3K` and shall not show small counts as `0K`.
- [x] AC-3 The `RunCostBadge` shall render the `compact` and `full` variants.
- [x] AC-4 IF the cost is `null` or `undefined`, THEN the `RunCostBadge` shall render a muted `—` (never `$0.00`).
- [x] AC-5 The PR list (`/repos/[repoId]/pulls`) shall show a COST column between Status and Updated with `<RunCostBadge variant="compact" usd={pr.cost_usd} />` per row, and `—` when `cost_usd` is null.
- [x] AC-6 WHEN a run in the Agent runs timeline (`RunHistory`) is settled and not an error, the timeline shall show `RunCostBadge variant="full"` (`$… · …K→…K`) under the run time.
- [x] AC-7 IF a timeline run ended in an error, THEN the timeline shall show no cost for it.
- [x] AC-8 The run trace drawer (`TraceBody` Stats) shall show a COST tile between Tokens and Findings with `formatUsd(stats.cost_usd)`, and `—` for a trace without `cost_usd`.
- [x] AC-9 WHEN the review's run is known (`ReviewRecord.run_id` → `RunSummary` from `usePrRuns`), the verdict banner shall show a `$` icon and `RunCostBadge variant="full"` under the PR SCORE ring; otherwise it shall show `—`.

## Edge cases
- EC-1 Unknown cost → `—`, never `$0.00` (→ AC-4, AC-5, AC-8).
- EC-2 Error run → no cost in the timeline (→ AC-7).
- EC-3 Trace older than the feature → COST tile `—` (→ AC-8).
- EC-4 Review whose run is not in `usePrRuns` → `—` in the banner (→ AC-9).
- EC-5 Very small token counts → no `0K` (→ AC-2).

## Non-functional requirements
- NFR-1 i18n — All copy in `messages/en`: `prReview.list.columns.cost`, `common.cost.tooltip`, `runs.trace.stat.cost`.
- NFR-2 cost — No new request: data comes from existing hooks.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| PR total cost | server `GET /repos/:id/pulls` → `PrMeta.cost_usd` | server (SPEC-01) | total of all runs, nullish |
| Run cost + tokens | server `GET /pulls/:id/runs` → `RunSummary.cost_usd` | server | nullish |
| Trace cost | server `GET /runs/:id/trace` → `RunStats.cost_usd` | server | nullish |
| Review → run link | `ReviewRecord.run_id` joined client-side with `usePrRuns` | server | — |

Types come from `@devdigest/shared` as type-only imports.

## Untrusted inputs
— Only numbers from the API are rendered.

## Open questions
—
