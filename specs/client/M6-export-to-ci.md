# Spec: Export to CI (client)
Spec ID: SPEC-26
Status: approved
Supersedes: —
Milestone: M6 · Related: SPEC-25 ([specs/server/M6-export-to-ci.md](../server/M6-export-to-ci.md)) · Design: `docs/design/export-to-ci/` (`screen_export.jsx` N12, `screen_cizruns.jsx` N13, `screen_agents.jsx` CITab)
Revision: R2 · 2026-12-17 · lab requirements: only targets with a generator are shown (AC-3), CI Runs shows the commit (AC-14); R1 · 2026-12-17 · renumbered from SPEC-24 (taken by M7 Multi-Agent Review on feature/L07); no requirement changed

## Problem and user
A workspace user has a ready review agent and no way in the studio to put it on every PR of a
repo or to see what it did there. The agent editor has Config, Skills and Evals tabs only, and
the sidebar has no CI Runs page.

This feature adds a CI tab, a four-step Export Wizard and a CI Runs page. It is a
deliberately small first version.

```mermaid
flowchart LR
  tab[CI tab: Add to CI] --> target[Target]
  target --> preview[Preview]
  preview --> configure[Configure]
  configure --> install[Install]
  install -->|Open a PR| done[PR link + secret reminder]
  install -->|Zip| file[Downloaded zip]
  install -->|GitHub error| err[Reason + token hint + zip]
  done --> runs[CI Runs]
```

## Goals / Non-goals
**Goals**
- G-1 Take an agent from its CI tab to an open PR in four steps.
- G-2 Show where an agent is deployed and set its gate.
- G-3 Show finished CI runs of all repos in one table.

**Non-goals**
- NG-1 Working CircleCI, Jenkins and Generic CLI targets.
- NG-2 Auto-refresh, filters and paging on the CI Runs page.
- NG-3 "Update CI config" and "Update available"; to update a repo the user goes through the wizard again.
- NG-4 Removing an installation; showing traces, finding texts or PR titles of CI runs.
- NG-5 Editing the manifest or skills in the wizard; they are edited in the studio.

## User stories
- US-1 As a workspace user, I want to choose the target and see everything that will be exported, so that nothing surprises me in the repo. (G-1 → AC-1, AC-2, AC-3, AC-4, AC-5)
- US-2 As a workspace user, I want to configure triggers and result posting and install with a PR or a zip, so that the agent runs on new PRs. (G-1 → AC-6, AC-7, AC-8, AC-9, AC-10)
- US-3 As a workspace user, I want the CI tab to show installations, the gate and recent runs, so that I know the state of my agent in CI. (G-2 → AC-11, AC-12)
- US-4 As a workspace user, I want a CI Runs page, so that I see verdicts, findings and cost and can open the job. (G-3 → AC-13, AC-14, AC-15)

## Acceptance criteria (EARS)
### Export Wizard
- [ ] AC-1 WHEN the user clicks Add to CI on the CI tab, the Export Wizard shall open on the first of its steps Target, Preview, Configure and Install. (verify: unit, e2e)
- [ ] AC-2 IF the agent's provider is not OpenRouter, THEN the CI tab shall disable Add to CI and show the reason. (verify: unit)
- [ ] AC-3 The Target step shall offer a choice of connected repos and GitHub Actions as the selected, recommended target, and no target whose generator does not exist (CircleCI, Jenkins and Generic CLI are not shown). (verify: unit)
- [ ] AC-4 WHEN the user opens the Preview step, the Export Wizard shall list every export file, show the contents of the selected one, and allow edits only in the workflow file. (verify: unit)
- [ ] AC-5 The Preview step shall warn that the system prompt and skills become readable to everyone with access to the repo. (verify: unit)
- [ ] AC-6 The Configure step shall offer the triggers `opened` and `synchronize` (on) and `reopened` (off), at least one of them required, and "Post results as" GitHub review (default, recommended), PR comment or exit code only. (verify: unit)
- [ ] AC-7 WHEN the user changes a Configure option, the Export Wizard shall regenerate the workflow, after a confirmation if the user has edited it. (verify: unit)
- [ ] AC-8 The Configure step shall explain that blocking a merge needs "Fail CI on" and a required status check, and that PRs from forks are skipped and count as passed. (verify: unit)
- [ ] AC-9 WHEN the user installs with "Open a PR with these files" or "Copy files as a zip", the Export Wizard shall show the PR link or start the download, with a reminder to add the `OPENROUTER_API_KEY` secret in the repo. (verify: unit, e2e)
- [ ] AC-10 IF the preview or the export fails, THEN the Export Wizard shall show the reason returned by the API, keep all input, and offer a retry and, on Install, the zip. (verify: unit)

### CI tab
- [ ] AC-11 WHEN the user opens the CI tab, the tab shall show each installation of the agent with its repo, workflow version and latest run status (or "Waiting for first run"), and the agent's latest 10 CI runs. (verify: unit)
- [ ] AC-12 WHEN the user selects "Fail CI on" Never, Critical, Warning + or Any, the CI tab shall save it to the agent and show "Export again to apply it in CI". (verify: unit)

### CI Runs page
- [ ] AC-13 WHEN the user opens the CI Runs page or clicks Refresh, the page shall request a refresh from GitHub and then show the updated list, with the stored runs visible meanwhile. (verify: unit)
- [ ] AC-14 The CI Runs page shall show time, PR number, repo, short commit SHA, agent, status, verdict, findings count, cost, duration and a "View job" link for each run, and "—" for an unknown value. (verify: unit)
- [ ] AC-15 IF the refresh fails for a repo, THEN the CI Runs page shall keep the stored runs and show the repo with the reason. (verify: unit)

## Edge cases
- EC-1 No connected repo → the Target step says so and links to adding one; Continue is disabled (→ AC-3)
- EC-2 The agent is not deployed anywhere → the CI tab shows "Not in CI yet" with Add to CI (→ AC-11)
- EC-3 No CI runs yet → the CI Runs page shows its empty state from the design (→ AC-13)
- EC-4 The user clicks Install twice → the action is disabled while a request runs, so one export is sent (→ AC-9)
- EC-5 The agent is already exported to the chosen repo → the same wizard exports it again (→ AC-9, NG-3)
- EC-6 A failed run has no agent or verdict → "—" and the failure reason (→ AC-14)
- EC-7 Saving "Fail CI on" fails → the selector returns to the stored value and an error is shown (→ AC-12)

## Non-functional requirements
- NFR-1 performance — The stored list is shown without waiting for GitHub; at most 100 runs are rendered (→ AC-13) (verify: unit)
- NFR-2 cost — No screen of this feature triggers a model call in the studio (verify: unit)
- NFR-3 security — GitHub errors, run data and file contents are rendered as text; "View job" and PR links open only `https://github.com/` URLs (verify: unit)
- NFR-4 compatibility — The Config, Skills and Evals tabs, the PR list and the PR timeline look and behave as before (verify: unit, e2e)
- NFR-5 observability — n/a: the API logs exports and refreshes (SPEC-25 NFR-5)
- NFR-6 testing — Component tests mock every API response; no real GitHub or LLM (verify: unit)
- NFR-7 a11y — All wizard controls work with the keyboard as native radio, checkbox and button roles, the current step is exposed to assistive technology, and status and verdict have text besides colour (verify: unit)
- NFR-8 i18n — All copy comes from the `ci` messages; dates, cost and duration use locale formatters (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Export files | server · `POST /agents/:id/export-ci/preview` (`CiFile`) | the studio | no model call; the runner bundle has only its size |
| Export result | server · `POST /agents/:id/export-ci` (`CiExport` or zip) | GitHub | reason and token hint on an error |
| Installations | server · `GET /ci/installations?agent_id=` (`CiInstallation`) | the studio | stored data |
| CI runs | server · `GET /ci/runs` (`CiRun`) | the studio | up to 100; `?agent_id=` for the CI tab |
| Refresh | server · `POST /ci/refresh` | GitHub | CI Runs page only; the CI tab shows stored runs |
| "Fail CI on" | server · `PUT /agents/:id` (`CiFailOn`) | the agent | the repo copy changes only after a new export |
| Connected repos | server · repos list | the studio | |

The call order between the page, the API and GitHub is the sequence diagram in SPEC-25.

**Who decided.** The user: the four wizard steps and their content, the CI Runs columns, the
CI tab content, and a very simple first version. The main session, pending the user's approval
of this spec: GitHub Actions only, the repo choice on the Target step, "View job" instead of
the design's "Trace", `reopened` off by default, four gate values instead of the design's
three, refresh on open and by button, and the non-goals. Proposed in this spec: editing only
the workflow file, and the confirmation before edits are replaced (the design puts Preview
before Configure, so a Configure change can overwrite them).

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| CI run data and failure reason | partly from a CI artifact | plain text, never markup | AC-14 |
| GitHub error text | third-party text | plain text | AC-10, AC-15 |

## Open questions
- Q-1 Should opening the CI tab also refresh from GitHub? Now its status can stay "Waiting for first run" until the CI Runs page is opened — non-blocking — user — keep it simple; the tab links to CI Runs.
- Q-2 Where "CI Runs" goes in the sidebar: the design has a GLOBAL section that the app does not have yet, and the parallel multi-agent work may add it too — non-blocking — для planner — add GLOBAL with this one item.
