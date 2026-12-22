# Spec: Export to CI (server)
Spec ID: SPEC-25
Status: approved
Supersedes: —
Milestone: M6 · Related: SPEC-26 ([specs/client/M6-export-to-ci.md](../client/M6-export-to-ci.md)) · Design: `docs/design/export-to-ci/` (N12 Export Wizard, N13 CI Runs, agent CI tab)
Revision: R4 · 2026-12-17 · user approved CI cost savings: a result already posted for the same diff and agent is reused, drafts are skipped until ready, only `.devdigest/` is checked out, a diff size limit (AC-26, AC-27, Workflow table); R3 · 2026-12-17 · lab requirements: the import binds each artifact to its run by repo id and PR head commit and stores that commit (AC-23, CI run fields, Untrusted inputs); R2 · 2026-12-17 · renumbered from SPEC-23/24 (taken by M7 Multi-Agent Review on feature/L07); R1 · 2026-12-16 · user approved two CI cost savings: a new push cancels the superseded job (Workflow table, NG-4, EC-11), machine-generated files are not sent to the model (AC-13, EC-12)

## Problem and user
A workspace user tunes a review agent in the studio, but it reviews a PR only when someone
starts a run by hand. There is no way to run the same agent on every PR of a repo.

With this feature the API generates the agent's config, a GitHub Actions workflow and a
bundled CI runner, and opens a PR with them. After the merge, GitHub Actions runs the agents
on each PR. The studio is local and cannot receive webhooks, so it reads finished runs from
GitHub when the user asks. This is a deliberately small first version; it covers the API and
the CI runner.

```mermaid
flowchart LR
  preview[Preview files] --> export{Install}
  export -->|open PR| pr[PR from devdigest/ci]
  export -->|zip| zip[User adds files]
  pr --> merged[Merged by a human]
  zip --> merged
  merged --> job[CI runner on each PR]
  job --> artifact[Result artifact]
  artifact --> refresh[Refresh in the studio]
  refresh --> runs[CI runs]
```

## Goals / Non-goals
**Goals**
- G-1 Deploy an agent to a repo through a reviewable PR, never by a direct change to the default branch.
- G-2 Run every deployed agent on each PR from files inside the repo, with a verdict and a merge gate.
- G-3 Bring finished CI runs into the existing run model without changing local run data.

**Non-goals**
- NG-1 Other CI systems (CircleCI, Jenkins, generic CLI), GitHub App, GitHub Enterprise.
- NG-2 Background or scheduled sync with GitHub.
- NG-3 "Update available" detection, bulk update, detection of manual edits in the repo, removal of files of unlinked skills, removal of installations.
- NG-4 Updating one PR comment in place, dismissing old reviews.
- NG-5 Traces and finding texts of CI runs in the studio.
- NG-6 Intent, repo-intel and project context in CI, so a CI review can differ from a local one; a working `memory.jsonl` (the file is empty).
- NG-7 Reviews of PRs from forks and Dependabot: GitHub gives them no secrets.

## User stories
- US-1 As a workspace user, I want to preview and edit what will be exported, so that I know what lands in the repo. (G-1 → AC-1, AC-2, AC-3, AC-4, AC-5)
- US-2 As a workspace user, I want the files delivered as one commit in a PR or as a zip, so that the config is reviewed like any code. (G-1 → AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12)
- US-3 As a reviewer, I want every deployed agent to review each PR and block the merge by its own gate, so that serious findings are not missed. (G-2 → AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-26, AC-27)
- US-4 As a workspace user, I want finished CI runs listed in the studio, so that I see what the agents did and what it cost. (G-3 → AC-20, AC-21, AC-22, AC-23, AC-24, AC-25)

## Acceptance criteria (EARS)
### Export
- [ ] AC-1 WHEN a client requests a preview for an agent, a connected repo, triggers and a post mode, the API shall return the export files listed in the Reference, with contents for every file except the runner bundle, which has only its size. (verify: it)
- [ ] AC-2 The exported agent manifest shall hold the agent's name, provider, model, system prompt, strategy, "Fail CI on" and the slugs of its enabled linked skills in link order. (verify: unit, contract)
- [ ] AC-3 The API shall give each agent and skill file a slug of `[a-z0-9-]` that is unique in the repo and, for an agent, stays the same after a rename. (verify: unit)
- [ ] AC-4 The generated workflow shall meet every rule in the Reference table "Workflow". (verify: unit)
- [ ] AC-5 WHEN an export request carries an edited workflow text of at most 100 KB, the API shall export that text unchanged and accept no other edited file. (verify: it)
- [ ] AC-6 WHEN a client exports with `open_pr`, the API shall put all export files into one commit on `devdigest/ci` and return the URL of its PR into the repo's default branch. (verify: it)
- [ ] AC-7 WHILE a PR from `devdigest/ci` is open, WHEN a client exports with `open_pr`, the API shall add the commit to that PR and keep the agents already in it. (verify: it)
- [ ] AC-8 WHILE no PR from `devdigest/ci` is open, WHEN a client exports with `open_pr`, the API shall restart the branch from the current tip of the default branch and open a new PR. (verify: it)
- [ ] AC-9 WHEN a client exports with `files`, the API shall return the same files as a zip without writing to GitHub. (verify: it)
- [ ] AC-10 WHEN an export succeeds, the API shall store one CI installation per agent and repo and raise the repo's workflow version by 1. (verify: it)
- [ ] AC-11 IF GitHub rejects the commit or the PR, THEN the API shall return 502 with GitHub's message and the token permissions from the Reference, and shall not store an installation. (verify: it)
- [ ] AC-12 IF the agent's provider is not `openrouter` or the runner bundle is not built, THEN the API shall reject the export with the reason before any write to GitHub. (verify: it)

### CI runner
- [ ] AC-13 WHEN the job starts, the CI runner shall review the PR once with each agent manifest in the repo and its skills, one after another, on the PR diff without the files listed in the Reference table "Excluded from review". (verify: unit)
- [ ] AC-14 IF that diff is empty, THEN the CI runner shall record `no_findings` for each agent without a model call or a post to the PR. (verify: unit)
- [ ] AC-15 The CI runner shall compute the verdict from finding severities and "Fail CI on": no findings → `approve`, gate tripped → `request_changes`, otherwise → `comment`. (verify: unit)
- [ ] AC-16 WHEN all agents have finished, the CI runner shall post each agent's result in the chosen mode (GitHub review, PR comment or nothing), with tripped gates last. (verify: unit)
- [ ] AC-17 IF GitHub rejects an `APPROVE` review, THEN the CI runner shall post the same review as `COMMENT` and keep the verdict `approve`. (verify: unit)
- [ ] AC-18 IF any agent's gate trips, its review fails or its result cannot be posted, THEN the CI runner shall exit non-zero after every agent has been processed. (verify: unit)
- [ ] AC-19 The CI runner shall write one result artifact per job with one entry per agent, including a failed entry with its reason. (verify: unit, contract)

### CI runs
- [ ] AC-20 WHEN a client requests a refresh, the API shall import the results of the 100 latest completed workflow runs of each repo with an installation, skipping runs from forks and runs whose job was skipped or cancelled. (verify: it)
- [ ] AC-21 WHEN a CI run is imported, the API shall store it as one finished run with `source` `ci` and no link to a local PR, so that PR timelines, PR list costs and skill statistics keep their values. (verify: it)
- [ ] AC-22 WHEN a refresh meets a result that is already stored (same repo, Actions run, attempt and agent), the API shall not add a second CI run. (verify: it)
- [ ] AC-23 IF a completed workflow run has a missing, expired, oversized or invalid artifact, or one whose repo id or head commit differs from the run's, THEN the API shall store one `failed` CI run for it with the reason and no agent. (verify: it)
- [ ] AC-24 IF GitHub cannot be read for a repo, THEN the refresh shall report that repo with the reason and still import the other repos. (verify: it)
- [ ] AC-25 WHEN a client lists CI runs, all or for one agent, the API shall return the latest 100 stored ones, newest first, with the fields in the Reference. (verify: it, contract)

### CI cost
- [ ] AC-26 WHEN an agent's result for the same reviewable diff, manifest, skills and post mode is already posted on the PR by the Actions bot, the CI runner shall reuse its verdict and findings count with cost 0, without a model call or a new post. (verify: unit)
- [ ] AC-27 IF the reviewable diff is larger than the workflow's diff limit (300 KB by default), THEN the CI runner shall fail every agent with the size and the limit as the reason, without a model call. (verify: unit)

### Reference
**Export files**

| Path | Content | Editable |
|---|---|---|
| `.devdigest/agents/<agent-slug>.yaml` | agent manifest (`AgentManifest`) | no |
| `.devdigest/skills/<skill-slug>.md` | name, description and body of one enabled linked skill | no |
| `.devdigest/memory.jsonl` | empty | no |
| `.devdigest/runner.mjs` | runner bundle | no, size only |
| `.github/workflows/devdigest-review.yml` | workflow | yes |

**Workflow** (one file and one job per repo, shared by all its agents)

| Rule | Value |
|---|---|
| Event | `pull_request` only, never `pull_request_target`; types `opened`, `synchronize`, optional `reopened`, always `ready_for_review`; no `paths` filter |
| Permissions | `contents: read`, `pull-requests: write`, nothing else |
| Job condition | skipped for draft PRs and PRs from forks and Dependabot |
| Steps | checkout of `.devdigest/` only, Node 24, run the bundled runner for all manifests with the post mode, upload the artifact even after a failure |
| Actions | only `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, pinned by commit SHA; no DevDigest action |
| Concurrency | one job per PR; a new push cancels the job that still runs for an older push |
| Secrets | `OPENROUTER_API_KEY` by name from Actions secrets, the automatic `GITHUB_TOKEN` |
| Diff limit | `DEVDIGEST_MAX_DIFF_KB`, 300 by default, editable in the preview |
| First line | comment with the workflow version |

**Excluded from review**

| Files | Why |
|---|---|
| `.devdigest/**`, the DevDigest workflow file | DevDigest's own export |
| `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `Cargo.lock`, `composer.lock`, `Gemfile.lock`, `poetry.lock`, `uv.lock`, `go.sum` in any folder | lockfiles |
| `*.min.js`, `*.min.css`, `*.map`, `*.snap` | generated output |

**Token permissions** (R-1): classic `repo` + `workflow`; fine-grained Contents, Workflows and Pull requests write, Actions read.

**CI run fields**: repo, PR number, head commit SHA of the run (from GitHub), agent, status (`succeeded`, `no_findings`, `failed` with reason), verdict, findings count, cost (null = unknown), duration, time, Actions URL. A tripped gate is `succeeded` with verdict `request_changes`.

## Edge cases
- EC-1 A second agent is exported to the same repo → its manifest and skills are added; the shared workflow is replaced by the new export, so the last triggers, post mode and edits win, visible in the PR diff (→ AC-5, AC-7)
- EC-2 The old `devdigest/ci` branch remains after a merge or a closed PR → it is restarted (→ AC-8)
- EC-3 The commit succeeds and opening the PR fails → the user retries and the branch is restarted (→ AC-8, AC-11)
- EC-4 An agent name has no Latin letters or equals another one → still a valid unique slug (→ AC-3)
- EC-5 The setup PR triggers its own workflow → the diff is empty after exclusions, so nothing is approved or billed (→ AC-14)
- EC-6 `OPENROUTER_API_KEY` is not set in the repo → failed entries with that reason, red job (→ AC-18, AC-19)
- EC-7 "Re-run" in GitHub → a new attempt is a new CI run (→ AC-22)
- EC-8 GitHub returns no PR number for a run → the number from the validated artifact is used, else it is empty (→ AC-25)
- EC-9 The artifact names an agent without an installation in that repo → that entry is skipped (→ AC-20)
- EC-10 One agent's review fails → the other agents still run and post (→ AC-18)
- EC-11 A new push arrives while the job runs → the old job is cancelled and not imported; model calls it already made are billed but not shown in the studio (→ AC-4, AC-20)
- EC-12 A PR changes only excluded files, such as a lockfile bump → `no_findings` without a model call; problems inside these files are not reported (→ AC-13, AC-14)

## Non-functional requirements
- NFR-1 performance — A preview makes no GitHub request, and a refresh downloads no artifact of an already imported run (→ AC-1, AC-22) (verify: it)
- NFR-2 cost — Preview, export and refresh make 0 model calls; CI reviews each push at most once per agent, with a job timeout of 15 minutes (verify: unit, it)
- NFR-3 security — No key or token value appears in export files, logs, artifacts or API responses (verify: unit, it)
- NFR-4 compatibility — Existing runs and traces read as before, and both copies of the changed `@devdigest/shared` contracts match (verify: it, contract)
- NFR-5 observability — One log line per export (repo, workflow version, PR URL) and per refreshed repo (found, imported, skipped, error) (verify: it)
- NFR-6 testing — Suites use no real LLM or GitHub; one test runs the built runner bundle against stubs (verify: unit, it)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Agent config, linked skills | server · agents and skills data | the studio | the repo holds a copy; export again to update it |
| Connected repo, default branch | server · repos data | the studio | only connected repos are accepted |
| Runner bundle | `agent-runner` build inside the DevDigest installation | DevDigest | no model call to build or export |
| Run facts: repo, repo id, PR, head commit, URL, time, attempt | GitHub REST API | GitHub | read on refresh only; artifacts live 90 days by default (R-3) |
| Verdict, counts, cost, duration | result artifact (`CiResultArtifact`) | the CI runner | model calls happen only in CI |
| CI run | `agent_runs` with `source` `ci` (`CiRun`) | the studio | user requirement |

Boundary contracts: `POST /agents/:id/export-ci/preview` (AC-1), `POST /agents/:id/export-ci`
(`CiExportInput` plus the optional edited workflow text → `CiExport` or a zip),
`GET /ci/installations?agent_id=`, `GET /ci/runs?agent_id=`, `POST /ci/refresh` (imported
count and per-repo errors). An agent or repo of another workspace gives 404.

```mermaid
sequenceDiagram
  participant W as Export Wizard
  participant A as API
  participant G as GitHub
  participant R as CI runner
  participant L as OpenRouter
  W->>A: export (open_pr)
  A->>G: one commit on devdigest/ci, PR
  A-->>W: PR URL or error + token hint
  Note over G: a human merges the PR
  G->>R: pull_request job
  Note over R: diff and PR text are untrusted
  R->>L: one review per agent
  R->>G: reviews or comments, artifact
  W->>A: refresh (CI Runs page)
  A->>G: completed runs, artifacts
  Note over A: the artifact is untrusted
  A-->>W: imported count, per-repo errors
```

**Who decided.** The user: the requirements in the user stories, `agent_runs` with
`source='ci'`, and a very simple first version. The main session, pending the user's
approval of this spec: one workflow and one job per repo, GitHub Actions only, `APPROVE` with
a fallback to `COMMENT`, OpenRouter only, no local PR link for CI runs, the security rules and
the non-goals. Proposed in this spec: a zip export also creates an installation, the workflow
version counts exports per repo, and the limits 100 KB, 1 MB, 100 runs and 15 minutes.

**Research.** R-1 token permissions; R-2 new personal repos forbid Actions approvals by
default; R-3 artifact retention and run fields; R-4 supported Node and action versions, no
secrets for forks, a skipped job counts as success for a required check.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| PR diff, title, description in CI | written by the PR author | the review engine's untrusted blocks and grounding; only `pull_request`, minimal permissions | AC-4, AC-13 |
| Result artifact | any workflow in the repo can upload one | 1 MB limit before and after unpacking, one expected JSON file, schema validation; the artifact's repo id and head commit must equal the run's; repo, PR, commit, URL and time come from GitHub, downloaded with the user's token; forks ignored | AC-20, AC-23 |
| Edited workflow text | free text from the client | size limit, fixed path, reviewed in the PR | AC-5 |
| Agent and skill names | free text used in file paths | slugs only | AC-3 |
| GitHub error text | third-party text | returned as plain text without token values | AC-11 |

## Open questions
- Q-1 Known risk: after `request_changes`, a later `COMMENT` from the bot probably does not clear the block (R-2, weak sources); a clean review clears it only where the repo allows Actions approvals — non-blocking — user — accept for the first version; a repo admin can dismiss the review.
- Q-2 Do agents whose names change order between pushes matter for the bot's shared review state? All agents post as one bot, and `AC-16` only protects one job — non-blocking — user — accept, the red required check still blocks the merge.
- Q-3 Does the list of runs return every attempt, and does a run keep its PR number after the PR closes? (R-3 found no answer) — non-blocking — для planner — check on a live repo.
- Q-4 Where to keep verdict, repo, PR number, Actions run and URL, which `agent_runs` does not have — non-blocking — для planner — a 1:1 record next to the run; never a second list of runs.
- Q-5 The existing commit operation builds on an old `devdigest/ci` tip and treats any read error as "branch missing" — non-blocking — для planner — adjust it for AC-8.
- Q-6 Action SHAs from R-4 were not checked against the source repos — non-blocking — для planner — verify before writing the template.
