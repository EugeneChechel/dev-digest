# Spec: Multi-Agent Review (client)
Spec ID: SPEC-24
Status: approved
Supersedes: —
Milestone: M7 · Related: SPEC-23 ([specs/server/M7-multi-agent-review.md](../server/M7-multi-agent-review.md)), SPEC-02 ([specs/client/M1-run-cost-badge.md](M1-run-cost-badge.md)), SPEC-18 ([specs/client/M5-pr-brief.md](M5-pr-brief.md)), SPEC-22 ([specs/client/M6-eval-pipeline.md](M6-eval-pipeline.md)) · Design: `docs/design/M7-multi-agent-review/` (Configure run, Columns, Tabs + detail, empty states, "Pick agents to run", Run Trace)

## Problem and user
A reviewer who wants more than one opinion on a PR can run one agent or all enabled
agents from the Run Review menu, with no hint of time or cost. The results are separate
accordions on the PR page. To learn whether two agents talk about the same line, the
reviewer reads both lists and compares them by eye.

With this feature the reviewer ticks agents in the agent picker on the PR page or on the
Configure run page, sees the estimate, and starts them together. The Multi-Agent Review
page shows one column or tab per agent with live status, the findings with the usual
actions, and a block that says who flagged what at each place. "View trace" opens the
same Run Trace sidebar the PR page has, so the logs of every agent are one click away.

```mermaid
flowchart LR
  pr[PR page: agent picker] --> n{Agents ticked}
  nav[Sidebar: Multi-Agent Review] --> cfg[Configure run page]
  cfg --> n
  n -- one --> runs[PR page: Agent runs tab]
  n -- two or more --> res[Multi-Agent Review page]
  cfg --> recent[Recent multi-agent runs] --> res
  runs --> res
  res --> cols[Columns]
  res --> tabs[Tabs + detail]
  cols --> side[Run Trace sidebar: Trace, Live log]
  tabs --> side
```

## Goals / Non-goals
**Goals**
- G-1 Choose any set of agents, with an estimate, from the PR page or the Configure run page.
- G-2 Compare the agents of one multi-agent run live and after it ends, in two views.
- G-3 See where agents agree and disagree at one place in the code.
- G-4 Open the log and trace of every agent in the existing Run Trace sidebar.
- G-5 Act on findings without leaving the page.

**Non-goals**
- NG-1 Memory: "Learn" is visible but does nothing until Memory exists.
- NG-2 "Reply to author" and the Compose Review drawer.
- NG-3 A new sidebar, new sidebar content or a new log view. Dropped findings stay log lines, cost stays one number per run, memory and specs show what the trace holds.
- NG-4 Made-up reasons for agents that did not flag a place.
- NG-5 Agent icons and colours chosen by the user.
- NG-6 A full history page; only the 5 newest multi-agent runs of a PR are listed.
- NG-7 The `j` / `k` / `a` / `d` shortcuts on the Multi-Agent Review page.
- NG-8 Merged and closed PRs in the PR list of Configure run; the agent picker on the PR page still covers them.
- NG-9 Blocking a second run while one is in progress.

## User stories
- US-1 As a reviewer, I want to tick agents on the PR page and see the estimate, so that I start the right set without leaving the PR. (G-1 → AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-73)
- US-2 As a reviewer, I want a Configure run page, so that I can pick a PR and agents in one place and return to recent runs. (G-1 → AC-16, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-24)
- US-3 As a reviewer, I want a column per agent with live status, so that I see who is done and what each one found. (G-2 → AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-68, AC-69, AC-70, AC-71, AC-72)
- US-4 As a reviewer, I want tabs with full finding detail, so that I can read and decide on one agent's findings. (G-2, G-5 → AC-39, AC-40, AC-41, AC-42, AC-43)
- US-5 As a reviewer, I want to open the log and trace of any agent in the sidebar I know from the PR page, so that I understand what the agent did and why it failed. (G-4 → AC-44, AC-45, AC-46, AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54)
- US-6 As a reviewer, I want places with each agent's verdict and a filter for disagreements, so that I look first where agents differ. (G-3 → AC-55, AC-56, AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63)
- US-7 As a keyboard or screen reader user, I want every control reachable and every status in words, so that I can use the feature without a mouse or colour vision. (G-1, G-2 → AC-64, AC-65, AC-66, AC-67)

## Acceptance criteria (EARS)
### P1 — Choosing agents (agent picker and Configure run page)
"The agent choice" below means the list in both places.

- [ ] AC-1 WHEN the user clicks "Run Review" on the PR page, the agent picker shall open with the heading "Pick agents to run". (verify: unit)
- [ ] AC-2 The agent choice shall list every agent of the workspace with a checkbox, its name and its estimate, and on the Configure run page also its description. (verify: unit)
- [ ] AC-3 The agent choice shall start with the enabled agents ticked, up to the first 10 in list order. (verify: unit)
- [ ] AC-4 The agent choice shall show the label "disabled" on a disabled agent and leave it unticked until the user ticks it. (verify: unit)
- [ ] AC-5 WHEN the user clicks "Select all", the agent choice shall tick the enabled agents, up to the first 10 in list order. (verify: unit)
- [ ] AC-6 WHILE the ticked agents are the ones "Select all" would tick, the agent choice shall show "Clear" in its place, which unticks every agent. (verify: unit)
- [ ] AC-7 WHILE an agent has no estimate, the agent choice shall show "no estimate yet" for it. (verify: unit)
- [ ] AC-8 WHILE at least one ticked agent has an estimate, the agent choice shall show a total as "≈ <longest duration> · <sum of costs>" with the hint "from past runs", and with "· parallel fan-out" when two or more agents are ticked. (verify: unit)
- [ ] AC-9 WHILE a ticked agent has an unknown duration or cost, the total shall say how many ticked agents are not fully included. (verify: unit)
- [ ] AC-10 The run button shall read "Run multi-agent review (N)" for two or more ticked agents, and for one agent "Run <agent name>" in the agent picker or "Run 1 agent" on the Configure run page. (verify: unit)
- [ ] AC-11 WHILE no agent is ticked, more than 10 are ticked, no PR is chosen or a start request is pending, the run button shall be disabled. (verify: unit)
- [ ] AC-12 WHEN a start request with two or more agents succeeds, the client shall open the Multi-Agent Review page of the new multi-agent run. (verify: unit)
- [ ] AC-13 WHEN a start request with one agent succeeds, the client shall open the Agent runs tab of the PR. (verify: unit)
- [ ] AC-14 IF a start request fails, THEN the agent choice shall show the error and keep the ticked agents. (verify: unit)
- [ ] AC-15 WHILE the PR has a run in progress, the agent choice shall show a notice with a link to the PR's Agent runs tab and keep the run button usable. (verify: unit)

### P1 — Configure run page
- [ ] AC-16 The sidebar shall have a "Multi-Agent Review" item in the WORKSPACE group that opens the Configure run page of the active repo. (verify: unit, e2e)
- [ ] AC-17 The Configure run page shall offer every open PR of the repo as "#<number> · <title>", including those with status `stale`. (verify: unit)
- [ ] AC-18 WHILE no PR is chosen, the Configure run page shall show "Pick a pull request first" in place of the agents. (verify: unit)
- [ ] AC-19 WHEN the user chooses "Configure run…" in the agent picker, the client shall open the Configure run page with that PR chosen. (verify: unit)
- [ ] AC-20 WHILE a PR is chosen, the Configure run page shall list its recent multi-agent runs (at most 5) with time, status, number of agents and cost, each linking to its Multi-Agent Review page. (verify: unit)
- [ ] AC-21 WHILE the workspace has no agent, the agent choice shall show an empty state with a link to the Agents page. (verify: unit)
- [ ] AC-22 WHILE the repo has no open PR, the Configure run page shall show an empty state with a link to Pull Requests. (verify: unit)
- [ ] AC-23 IF loading PRs or agents fails, THEN the Configure run page shall show the error with a Retry button. (verify: unit)
- [ ] AC-24 IF loading estimates fails, THEN the agent choice shall show "no estimate yet" for every agent and stay usable. (verify: unit)

### P1 — Multi-Agent Review page: shell and Columns
Column status as the page shows it:

```mermaid
stateDiagram-v2
  [*] --> Running
  Running --> Done : review stored
  Running --> Failed : error or restart
  Running --> Cancelled : Cancel or Cancel all
```

- [ ] AC-25 The Multi-Agent Review page shall show the PR number and title, the agent count, "parallel fan-out", the total duration and the total cost. (verify: unit)
- [ ] AC-26 WHILE `cost_incomplete` is true, the Multi-Agent Review page shall mark the total cost as incomplete in words. (verify: unit)
- [ ] AC-27 The Multi-Agent Review page shall switch between Columns (the default) and Tabs + detail without loading the run again. (verify: unit)
- [ ] AC-28 The Multi-Agent Review page shall keep the view, the chosen agent tab and the open run trace in the URL, so that a reload restores them. (verify: unit)
- [ ] AC-29 WHEN the user opens another multi-agent run, the Multi-Agent Review page shall start with that URL's view, tab and sidebar and none of the previous run's. (verify: unit)
- [ ] AC-30 WHILE the multi-agent run is `running`, the Multi-Agent Review page shall refresh it every 4 s, and stop refreshing when it is `done`. (verify: unit)
- [ ] AC-31 The Columns view shall show one column per agent in launch order, with name, status in words, duration, cost and score in the header. (verify: unit)
- [ ] AC-32 WHILE a column is `running`, its header shall show the time elapsed since the start. (verify: unit)
- [ ] AC-33 WHILE a value such as score or cost is unknown, the Multi-Agent Review page shall show "—", never 0. (verify: unit)
- [ ] AC-34 WHEN a column is `done`, it shall list each finding with severity, title and `file:line` and the number of findings, or "No findings." when there are none. (verify: unit)
- [ ] AC-35 WHILE a column is `failed`, it shall show the error text, or "Interrupted" when the run has none. (verify: unit)
- [ ] AC-36 WHILE a column is `running`, it shall offer "Cancel", which cancels that run only. (verify: unit)
- [ ] AC-37 WHILE two or more columns are `running`, the Multi-Agent Review page shall offer "Cancel all", which cancels every running run. (verify: unit)
- [ ] AC-38 WHILE the multi-agent run is `stale`, the Multi-Agent Review page shall show "PR has new commits" and link findings to GitHub at the recorded head SHA. (verify: unit)

### P1 — Tabs + detail
- [ ] AC-39 The Tabs + detail view shall show one tab per agent with its name and its score, or its status when it has no score. (verify: unit)
- [ ] AC-40 WHEN an agent tab is chosen, the Tabs + detail view shall show the agent's summary, score, duration, cost and its findings with confidence, rationale and suggested fix. (verify: unit)
- [ ] AC-41 WHEN the user clicks Accept or Dismiss on a finding, the client shall save that decision for this finding only and show it in both views. (verify: unit)
- [ ] AC-42 The finding detail shall offer "Turn into eval case" with the behaviour of SPEC-22. (verify: unit)
- [ ] AC-43 The finding detail shall show "Learn" as unavailable with the explanation "Available with Memory", reachable by pointer and keyboard. (verify: unit)

### P1 — Run Trace sidebar for every agent
The sidebar is the one the PR page already opens for a run. This page only chooses the
run and passes its status.

```mermaid
stateDiagram-v2
  [*] --> LiveLog : View trace on a running agent
  [*] --> Trace : View trace on a done, failed or cancelled agent
  LiveLog --> LiveLog : run settles, lines stay, trace loads
  LiveLog --> Trace : user picks Trace
  Trace --> LiveLog : user picks Live log
  LiveLog --> [*] : close
  Trace --> [*] : close
```

- [ ] AC-44 The Columns view shall show "View trace" in every column, in each of the statuses `running`, `done`, `failed` and `cancelled`. (verify: unit)
- [ ] AC-45 The Tabs + detail view shall show "View trace" in the agent detail, in each of the statuses `running`, `done`, `failed` and `cancelled`. (verify: unit)
- [ ] AC-46 WHEN the user clicks "View trace", the client shall open the Run Trace sidebar on the Multi-Agent Review page for the run of exactly that agent, with the agent name and PR number in its title. (verify: unit, e2e)
- [ ] AC-47 WHEN the sidebar opens for a `running` run, it shall show the Live log tab and append events as they arrive, after replaying the earlier ones. (verify: unit)
- [ ] AC-48 WHEN the sidebar opens for a `done`, `failed` or `cancelled` run, it shall show the Trace tab. (verify: unit)
- [ ] AC-49 WHEN a run has a stored trace, the Trace tab shall show the sections Configuration, Stats, Findings (this run's), Prompt assembly, Tool calls and Raw output. (verify: unit)
- [ ] AC-50 WHEN a run has a stored trace, the Live log tab shall show its stored log. (verify: unit)
- [ ] AC-51 WHEN the user clicks "Copy raw output", the sidebar shall copy the raw output of the shown run; while there is none, the button is disabled. (verify: unit)
- [ ] AC-52 WHEN the run settles while the sidebar is open, the sidebar shall keep the chosen tab and the received log lines until the stored trace is loaded. (verify: unit)
- [ ] AC-53 IF the run has settled and its trace is not available, THEN the sidebar shall show "No trace available yet." and ask again every 4 s, at most 15 times while it is open. (verify: unit)
- [ ] AC-54 WHEN the user closes the sidebar, the client shall return to the same view and agent tab. (verify: unit)

### P1 — Where agents disagree
- [ ] AC-55 WHEN every run has settled and at least two agents have a review, the block "Where agents disagree" shall show under both views every group with `file:lines`, title and one take per agent. (verify: unit)
- [ ] AC-56 WHILE any run is `running`, the block shall show "Waiting for N agents" in place of the groups. (verify: unit)
- [ ] AC-57 WHILE every run has settled and fewer than two agents have a review, the block shall say that at least two finished agents are needed to compare. (verify: unit)
- [ ] AC-58 The block shall show each take as the severity with its note, "did not flag" without a reason, or "no result". (verify: unit)
- [ ] AC-59 WHEN the user turns on "Show only conflicts" (off at first), the block shall show only groups marked as a disagreement. (verify: unit)
- [ ] AC-60 WHILE no group is left to show, the block shall show "No conflicts — the agents agree on every flagged location." when findings exist, or "No findings." when no agent has any. (verify: unit)
- [ ] AC-61 WHEN the user clicks a group's location, the client shall open the PR's Files changed tab at that file and line. (verify: unit)
- [ ] AC-62 WHEN the user clicks a take with a finding, the client shall open Tabs + detail at that agent with its strongest finding in the group expanded. (verify: unit)
- [ ] AC-63 WHILE all findings of a take are dismissed, the block shall show that take muted with the word "dismissed". (verify: unit)

### P2 — Links, accessibility and layout
- [ ] AC-64 The agent choice shall expose the agents as a named group of native checkboxes that toggle with Space. (verify: unit)
- [ ] AC-65 WHEN the user presses Escape in the agent picker, it shall close and return focus to "Run Review". (verify: unit)
- [ ] AC-66 The view switch and the agent tabs shall be operable by keyboard and expose which one is selected. (verify: unit)
- [ ] AC-67 WHEN a column's status changes, the Multi-Agent Review page shall announce the agent name and the new status through a polite live region. (verify: unit)
- [ ] AC-68 WHILE a run belongs to a multi-agent run, the Agent runs tab shall show a link to its Multi-Agent Review page. (verify: unit)
- [ ] AC-69 WHILE there are more than 5 agents, the columns and the takes shall keep a minimum width of 220 px and scroll horizontally inside their own block. (verify: manual)
- [ ] AC-70 IF the multi-agent run does not exist, THEN the Multi-Agent Review page shall show "Multi-agent run not found" with a link to the Configure run page. (verify: unit)
- [ ] AC-71 IF loading the multi-agent run fails for another reason, THEN the Multi-Agent Review page shall show the error with a Retry button. (verify: unit)
- [ ] AC-72 IF several runs fail, THEN the Multi-Agent Review page shall show the reasons in their columns and raise at most one error toast per distinct text. (verify: unit)
- [ ] AC-73 WHILE more than 10 agents are ticked, the agent choice shall state that at most 10 agents can run at once. (verify: unit)
- [ ] AC-74 The Multi-Agent Review page shall cut agent names, finding titles and file paths that do not fit and give the full text on hover and focus. (verify: unit)
- [ ] AC-75 The Multi-Agent Review page shall render model, PR and provider text without executing any HTML in it. (verify: unit)
- [ ] AC-76 IF the URL names an unknown view, agent or run, THEN the Multi-Agent Review page shall fall back to Columns, the first agent and a closed sidebar. (verify: unit)

## Edge cases
- EC-1 The PR is merged or closed → the agent picker keeps today's "informational" warning and still runs (→ AC-1, NG-8).
- EC-2 The run settles with the sidebar open on Live log → lines stay, the Trace tab fills in (→ AC-52).
- EC-3 The run is `done` before its trace is written → the sidebar asks again (→ AC-53).
- EC-4 Cancelled while a model call is in progress → column is `cancelled` at once; the trace arrives when the call returns, or after reopening the sidebar if that takes over 60 s (→ AC-53).
- EC-5 Run interrupted by an API restart → "Interrupted", and no trace exists (→ AC-35, AC-53).
- EC-6 Failed or cancelled run with a trace → the Trace tab opens; raw output is empty, so copying is disabled (→ AC-48, AC-51).
- EC-7 The user opens "View trace" of another agent → the sidebar shows that run only (→ AC-46).
- EC-8 Multi-agent run opened from an old link → same page, no refreshing (→ AC-30, AC-70).
- EC-9 Agent deleted later → its column keeps the launch name (→ AC-31).
- EC-10 Long agent names, titles and paths → cut with the full text available on hover and focus (→ AC-74).
- EC-11 Two clicks on the run button → one request (→ AC-11).
- EC-12 Merged PR opened on the Configure run page through a link → it is shown as chosen, though the list does not offer it (→ AC-19, NG-8).
- EC-13 More than 10 agents → the user can tick more, the run button stays disabled and the limit is stated (→ AC-11, AC-73).
- EC-14 Model text with HTML or script → shown as text (→ AC-75).

## Non-functional requirements
- NFR-1 performance — The Multi-Agent Review page holds 0 event streams while the sidebar is closed and at most 1 while it is open (browsers allow about 6 connections per origin) (verify: unit)
- NFR-2 cost — Opening pages, estimates, views and the sidebar cause 0 model calls; only the run button starts runs (verify: unit)
- NFR-3 security — Model, PR and provider text is rendered as text or through the existing Markdown view, never as raw HTML (→ AC-75) (verify: unit)
- NFR-4 compatibility — The Run Trace sidebar and the finding card keep their behaviour on the PR page; runs without `multi_agent_run_id` show no link (→ AC-68) (verify: unit)
- NFR-5 observability — n/a: the client writes no logs; the API logs start and end of a multi-agent run (SPEC-23 NFR-5)
- NFR-6 testing — Hermetic component tests with mocked API and event stream; the browser journey uses seeded runs and no model (verify: unit, e2e)
- NFR-7 a11y — WCAG 2.2 AA: severity, status and selection are readable without colour; the sidebar takes focus on open and returns it to "View trace" on close (→ AC-64, AC-65, AC-66, AC-67) (verify: unit)
- NFR-8 i18n — All copy comes from the message catalogue with plural forms; text that names worktrees, a queue or "every enabled agent" is replaced (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| PRs | server · `GET /repos/:id/pulls` | server | open PRs only in the list |
| Agents | server · `GET /agents` | server | name, description, enabled |
| Estimates | server · `GET /agents/run-estimates` (`AgentRunEstimate`) | past runs | no model call; totals are computed in the client |
| Start | server · `POST /pulls/:id/review` with `agentIds` | server | `multi_agent_run_id` decides where to go |
| Multi-agent run | server · `GET /multi-agent-runs/:id` (`MultiAgentRun`) | server | refreshed every 4 s while running |
| Recent runs | server · `GET /pulls/:id/multi-agent-runs` | server | 5 newest |
| Log and trace | server · `/runs/:id/events`, `/runs/:id/trace` (`RunTrace`) | server | existing routes, no new one |
| Agent icon and colour | client | order of the column | one icon, fixed palette, decoration only |

```mermaid
sequenceDiagram
  participant U as reviewer
  participant P as the Multi-Agent Review page
  participant S as the Run Trace sidebar
  participant A as the API
  P->>A: GET /multi-agent-runs/:id
  A-->>P: columns (model text is untrusted)
  loop every 4 s while running
    P->>A: GET /multi-agent-runs/:id
  end
  U->>P: View trace on agent X
  P->>S: open for the run of agent X
  alt run is running
    S->>A: GET /runs/:id/events (one stream)
    A-->>S: replay, then live events
    A-->>S: stream ends when the run settles
  end
  S->>A: GET /runs/:id/trace
  alt trace not written yet
    A-->>S: 404
    S->>A: ask again every 4 s, at most 15 times
  end
  A-->>S: trace with the stored log
```

If the API is unavailable while the page refreshes, the last data stays visible and the
next refresh tries again.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Finding title, rationale, suggestion, summary, notes | model output | text or the existing Markdown view | AC-75 |
| PR title, file paths, agent run log | written by the PR author or copied from the diff | text only | AC-75 |
| Provider error text | third-party text | text only | AC-35, AC-75 |
| Run, view and agent in the URL | anyone can edit a link | an unknown value falls back to Columns, the first agent and a closed sidebar | AC-76 |

## Open questions
- Q-1 The Agent runs tab opens one event stream per running agent, so 6 or more parallel agents can block its other requests — non-blocking — user — leave it: multi-agent runs open the new page, which has at most one stream; fix the tab as a separate task if it hurts.
- Q-2 AC-69 is checked by hand because the component test environment has no layout — non-blocking — для planner — check once at 1280 px with 6 agents.
