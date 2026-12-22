# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]
  TOUR["/repos/:repoId/tour<br/>onboarding tour"] -->|"GET · POST /repos/:id/onboarding"| API

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · skills · evals)"]
  EVALDASH["/eval<br/>Eval Dashboard"] -->|"GET /eval/dashboard"| API
  CIRUNS["/ci-runs<br/>CI Runs"] -->|"GET /ci/runs · POST /ci/refresh"| API
  AGENT -->|"?tab=ci: /ci/installations · /ci/runs · /agents/:id/export-ci(/preview)"| API
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments · /pulls/:id/smart-diff · /pulls/:id/blast · /pulls/:id/history · GET · POST /pulls/:id/brief<br/>POST /repos/:id/resync · POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  AGENTS -->|"/agents · /agents/:id · /agents/:id/eval-cases · /agents/:id/eval-runs · /eval-runs/:id · /eval-runs/compare"| API
  SETTINGS -->|"/settings · /providers"| API
```

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Onboarding tour

`/repos/:repoId/tour` (`src/app/repos/[repoId]/tour/page.tsx`) renders
`OnboardingTourView`. Nav item "Onboarding Tour" sits after Pull Requests, with
the `g o` shortcut (`src/vendor/ui/nav.ts`). Spec:
[SPEC-16](../specs/client/M5-onboarding-generator.md).

- Data comes only from `src/lib/hooks/onboarding.ts`: `useOnboardingTour` polls
  `GET /repos/:id/onboarding` every 2 s while `generation.state` is `generating`,
  and `useGenerateOnboarding` sends the only `POST`.
- `repoId` `_` shows the pick-a-repo state without a request; an unknown repo id
  shows not-found.
- Reasons map to one recovery action (`REASON_RECOVERY` in
  `OnboardingTourView/constants.ts`): add a key, Resync (`no_index`,
  `index_failed`, `index_partial`, `repo_facts_missing`) or Retry
  (`model_failed`, `model_output_invalid`, `generation_timeout`,
  `index_unreadable`).
- A stale tour shows a banner with Regenerate. Mermaid diagrams render with
  `securityLevel: "strict"`; "Copy as Markdown" replaces a share link.
- Copy is in `messages/en/onboarding.json`; the displayed model comes from
  `src/lib/feature-models.ts` unless settings override it.

## Files changed tab (Smart Diff)

`DiffTab` (`src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`)
shows the PR's files in one of two orders. The toggle at the top of the tab
switches between them, and **Smart order** is the default (`DEFAULT_DIFF_ORDER`
in `DiffTab/constants.ts`).

- **Smart order** groups files by role in the fixed order Core, Tests, Wiring,
  Docs, Boilerplate (`SMART_DIFF_ROLE_ORDER` in `src/lib/smart-diff.ts`, a runtime
  mirror of the server's `ROLE_ORDER`). The grouping comes from
  `GET /pulls/:id/smart-diff` through `useSmartDiff` (`src/lib/hooks/smart-diff.ts`);
  see [server/README.md](../server/README.md#smart-diff) for the classifier.
  Docs and Boilerplate start collapsed (`COLLAPSED_ROLES`). Each group header is
  sticky below the PR header (`use-sticky-top.ts` measures the element marked
  `data-pr-detail-header`) and shows a files-with-findings counter and file count.
  The counter appears only once the PR has at least one review. Before that, the
  tab shows "Review not run yet".
- **Original order** is the flat GitHub order. The tab also falls back to it, with
  a short notice, when the smart-diff request fails.

`buildRenderGroups` (`DiffTab/helpers.ts`) joins the server grouping with the PR's
files and findings. A file the response doesn't list goes into Core.

**Finding comments in the diff.** Each finding renders right under the line it
starts on, with a severity stripe and label on the line and a severity dot on the
file header. The group counter dot shows the highest severity in the group.
Dismissed findings don't count towards a dot. A finding whose start line isn't in
the file's patch is listed at the end of that file under "findings outside the
diff" (`OffPatchFindings`). The shared **Show/Hide comments** button toggles
finding cards together with GitHub comments; dots, stripes and labels stay visible.

**Render-slot design.** `src/components/diff-viewer` knows nothing about the PR
shared `FindingCard` (`src/components/finding-card`). `DiffViewer` takes an optional `findings: DiffFindingApi`
(`diff-viewer/findings.ts`), next to `commenting`. It carries the findings, the
`show` flag and a `renderFinding(finding)` slot. `DiffTab` fills the slot with the
shared `FindingCard` and `useFindingAction()`, so accept and dismiss work in
place. Without `findings`, the viewer renders as before.

**Refetching.** `useSmartDiff` uses `staleTime: 0`. Finding actions, deleting a
run or review, and a run that finishes while the tab is open
(`useReviewResultsSync` in `src/lib/hooks/reviews.ts`) invalidate the
smart-diff and reviews queries.

## Overview tab: PR Brief

`PrBrief` renders `BriefCard` (`.../PrBrief/_components/BriefCard/BriefCard.tsx`)
above the Intent and Blast radius cards. It reads the stored brief with
`usePrBrief` and generates or regenerates with `useGenerateBrief`
(`src/lib/hooks/brief.ts`), which call `GET` and `POST /pulls/:id/brief`. The
card shows the summary, risk areas, review focus items, the inputs that were
missing, and a stale badge with Regenerate. Copy is in `messages/en/brief.json`.
Server side: [server/README.md](../server/README.md#pr-brief). Spec:
[SPEC-18](../specs/client/M5-pr-brief.md).

**Deep link into Files changed.** Activating a review focus item or a risk file
that belongs to the PR opens `?tab=diff&file=<path>&line=<line>` (`line` is
optional). The helpers are in `src/lib/pr-deep-link.ts`: `buildDiffDeepLink`,
`parseDiffDeepLink` (accepts `line` only as a positive integer) and
`tabSwitchSearch` (drops `file` and `line` when you switch tabs). The PR page
(`page.tsx`) parses the target and `DiffTab` expands the file's group and card,
scrolls to it, and highlights the line. A file or line that is not in the diff
shows a notice instead.

Known debt: the "blocker" rule is duplicated in `ReviewRunAccordion`.

## Overview tab: Blast radius card

`PrBrief` (`.../pulls/[number]/_components/PrBrief/PrBrief.tsx`) renders
`BlastRadiusCard` in the right column, next to the Intent card. The card shows
what else the diff can affect, read from the repo-intel index (no model call).
Server side: [server/README.md](../server/README.md#blast-radius). Spec:
[specs/client/M4-blast-radius.md](../specs/client/M4-blast-radius.md).

Hooks live in `src/lib/hooks/blast.ts`:

| Hook | Does |
|---|---|
| `useBlastRadius(prId)` | `GET /pulls/:id/blast` |
| `usePriorPrs(prId)` | `GET /pulls/:id/history`; `staleTime` 5 min, `retry: false` |
| `useResyncBlast(repoId, prId)` | `POST /repos/:id/resync`, then polls `GET /repos/:id/index-state` (`useRepoIntelStatus`) until `updatedAt` is newer than the click, then refetches the blast map; gives up after `RESYNC_POLL_TIMEOUT_MS` (130 s) |

Query keys come from `blastKeys` (`blast.ts`) and `repoIntelKeys` (`repo-intel.ts`).

The card (`.../PrBrief/_components/BlastRadiusCard/`) shows:

- A summary row: symbols, callers (with the indirect count), endpoints, cron/jobs.
- A Tree / Graph switch, hidden when nothing is downstream. The choice is local
  state, not in the URL. `BlastTree` has one collapsible row per symbol in rank
  order (the first is open). Callers are `file:line` links built with
  `githubBlobUrl(repoFullName, ref ?? baseRef, file, line)`. Indirect callers are
  nested under their `via` caller. Endpoint chips and cron chips are separate rows.
  `BlastGraph` is a dependency-free SVG.
- `IndexDegradedNotice`: an "Index incomplete" badge with the reason and a Resync
  button. There is no button for `flag_off` (`RESYNCABLE` in
  `IndexDegradedNotice/constants.ts`).
- Empty states `noSymbols` and `noDownstream`, and an error state with Retry.
- `PriorPrs`: a collapsible "Prior PRs touching these files" list with a count.
  It shows a message when GitHub is unavailable.

All copy comes from `messages/en/blast.json`. Links use the index's `ref`
(its last indexed commit), so line numbers may differ from the PR head.

## Eval pipeline

Three places use the eval API (server side: [../server/README.md](../server/README.md#eval-pipeline)).
Every call goes through `src/lib/hooks/eval.ts`; constants and formatters are in `src/lib/eval.ts`
(the runtime constants mirror the server, because `client/` imports only types from `@devdigest/shared`).
Specs: [client](../specs/client/M6-eval-pipeline.md), [server](../specs/server/M6-eval-pipeline.md).

- **Finding card** (`src/components/finding-card/_components/EvalCaseAction`). Every finding without a case shows **Turn into eval case**. A decided finding opens the modal directly (accepted → `must_find`, dismissed → `must_not_flag`); an undecided one first asks which expectation the case keeps and records it as Accept or Dismiss (`useFindingAction`), then opens the modal. A finding with `eval_case_id` shows **In eval set**, a link to `/agents/:id?tab=evals`. The agent of the case is read lazily with `GET /eval-cases/:id` (`useEvalCase`).
- **Eval case modal** (`src/components/eval-case-modal/`). In `draft` mode it loads `GET /findings/:id/eval-case-draft` (`useEvalDraft`) with a scope toggle (`file` or `pr`), an agent picker and a confirmation box for `must_not_flag`. Save sends `head_sha` and `input_sha256` from the draft. On 409 `eval_case_head_changed` it offers **Reload draft**. In `edit` mode it changes name, notes and expectations; the input stays frozen. In `manual` mode (Case Editor, **New eval case** in the Evals tab) the user pastes a unified diff, a PR title and expectations; Save posts `POST /agents/:id/eval-cases/manual` (`useCreateManualEvalCase`). Known server error codes have their own messages in `messages/en/eval.json` (`KNOWN_ERROR_CODES` in `constants.ts`).
- **Evals tab** (`/agents/:id?tab=evals`, `AgentEditor/_components/EvalsTab/`). Run controls, metric cards with deltas against the previous `done` run, a metric trend (`EvalTrendChart`: recall, precision and citation pass rate per `done` run, tooltip with model, prompt version, eval set version, cost and cases; a warning and dashed markers when runs use different eval sets), the case list (edit, delete, **New eval case**), a stale banner, and run history with a **Compare** modal (`CompareModal`, two finished runs selected). **Run** starts `POST /agents/:id/eval-runs`; a 409 `eval_run_active` follows the run already going. `useEvalRun` polls `GET /eval-runs/:id` every 2 s (`EVAL_POLL_MS`) while the run is `queued` or `running`; `useEvalRunSync` then refreshes the cases, the history and the dashboard.
- **Eval Dashboard** (`/eval`, `src/app/eval/_components/EvalDashboardView/`). One row per enabled agent (or any agent with evals) with its latest run, a Stale badge, and the recent runs. **Run all agents** (`useStartAllEvalRuns`) starts one run per agent with cases and no run in progress, one request after another. Nav item **Eval Dashboard** (`src/vendor/ui/nav.ts`).

## Export to CI

Two places use the CI API (server side: [../server/README.md](../server/README.md#export-to-ci), runner: [../agent-runner/README.md](../agent-runner/README.md)). Hooks are in `src/lib/hooks/ci.ts`, constants in `src/lib/ci.ts`, copy in `messages/en/ci.json` (namespace `ci`). Specs: [client](../specs/client/M6-export-to-ci.md), [server](../specs/server/M6-export-to-ci.md).

- **CI tab** (`/agents/:id?tab=ci`, `AgentEditor/_components/CiTab/`). Lists the agent's installations with the last run status, the **Fail CI on** gate (saved through `useUpdateAgent`), the agent's latest CI runs, and **Add to CI**, which opens the Export Wizard (`CiTab/_components/ExportWizard`). The button is disabled for an agent whose provider is not OpenRouter. The tab shows stored data only; it never asks GitHub.
- **CI Runs page** (`/ci-runs`, `src/app/ci-runs/_components/CiRunsView/`). Shows stored runs at once. Opening the page and **Refresh** call `POST /ci/refresh` (`useCiRefresh`); repos that fail are listed above the table. The table is `src/components/ci-runs-table/`. Nav item **CI Runs** (`src/vendor/ui/nav.ts`).

`use-focus-trap.ts` was moved to `src/lib/` and is shared by the eval case modal, the Compare modal and `CreateSkillModal`.

## Multi-Agent Review

- **Starting.** `src/components/agent-picker/` is the one agent choice, used by the PR page's
  **Run Review** popover and the **Configure run** page (`/repos/[repoId]/multi-agent?pr=N`,
  nav item *Multi-Agent Review*). Enabled agents are ticked by default (first 10); each row
  shows its estimate (`useRunEstimates`) and the footer the parallel total. Two or more agents
  open the result page; one agent opens the PR's Agent runs tab.
  Without `?pr=` the page lists the repo's 10 newest multi-agent runs (`useRepoMultiAgentRuns`),
  each with its PR, so past runs stay reachable after navigating away.
- **Result page** (`/repos/[repoId]/multi-agent/[runId]`, `MultiAgentRunView/`): **Columns**
  (one per agent, scrolling inside its own block past 5) or **Tabs + detail** with the full
  `FindingCard`, plus **Where agents disagree** under both. View, agent tab and open trace
  live in the URL (`view`, `agent`, `trace`). The run polls every 4 s while running; Cancel and
  Cancel all call `POST /runs/:id/cancel`.
- **Logs.** *View trace* opens `src/components/run-trace-drawer/` — the same sidebar as the PR
  page (configuration, stats, prompt assembly, tool calls, raw output, Live log). A running run
  opens on Live log; the stored trace is retried every 4 s (max 15) while it is not written.
- `src/components/finding-card/` and `run-trace-drawer/` moved out of the PR route so both
  pages share them; `src/components/hover-hint/` gives cut-off text its full value on hover
  and focus.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
