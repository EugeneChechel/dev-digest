# ADR 0006: The CI runner is copied into the user's repository, not published as a marketplace action

**Status:** accepted · **Date:** 2026-12-17 · **Scope:** `server/` (`src/modules/ci/`), `agent-runner/`, the exported `.devdigest/` files and `.github/workflows/devdigest-review.yml`

## Context

Export to CI lets a user run a DevDigest reviewer agent on every pull request in GitHub Actions. The job needs the agent's prompt, its skills and the review engine, and it must work for a user who only has a repository and an OpenRouter key. Two ways to ship the engine were possible: a published GitHub Action that the workflow references by name, or the runner code committed into the user's repository.

DevDigest is local-first and has no hosting of its own. A published action would need a release process, versioning and a public repository, and a user could not see or change what runs with their secrets.

## Decision

1. **The runner is a file in the user's repository.** `agent-runner/build.mjs` bundles the runner and its dependencies into one ESM file. An export commits it as `.devdigest/runner.mjs`. The workflow runs `node .devdigest/runner.mjs --post-as <mode>`. The server reads the bundle from `agent-runner/dist/runner.mjs` (`ciRunnerPath` in `src/platform/config.ts`); the bundle is built, not committed.
2. **The agent is data next to it.** The agent is exported as `.devdigest/agents/<slug>.yaml`, its enabled skills as `.devdigest/skills/<slug>.md`, and an empty `.devdigest/memory.jsonl`. Several agents share one workflow; later exports add files and leave other agents' files untouched.
3. **The workflow is generated and pinned.** `renderWorkflow` (`src/modules/ci/domain/workflow.ts`) produces a `pull_request` workflow with `contents: read` and `pull-requests: write`, no fork or Dependabot runs, a 15-minute timeout, one job per PR, and every third-party action pinned by commit SHA. The workflow is the one editable file in the preview; `workflow_version` in `ci_installations` records which version a repository has.
4. **Results come back as an artifact.** The runner writes `devdigest-result.json`; the job uploads it as `devdigest-result-<run_attempt>`. The studio imports it on Refresh (`POST /ci/refresh`) and treats it as untrusted input (size cap, schema check, fork runs ignored).
5. **Delivery without a token.** Export either opens a PR on the branch `devdigest/ci` through the GitHub token, or returns the same files as a zip.

## Consequences

- The user sees and owns every file that runs with their secrets, and can pin, audit or edit them. No DevDigest-hosted infrastructure is involved.
- The runner is a snapshot. An older repository keeps the old runner until the user exports again; the studio does not update it by itself.
- The runner cannot import the server, so a few constants and the diff-path helpers are copied (`agent-runner/src/run.ts`, `src/diff-paths.ts`). No test compares these copies with the server (only the two `@devdigest/shared` copies are compared), so a change to the file layout or the helpers must be made in both places.
- The exported files are readable by everyone with access to the repository. The wizard warns about it.
- The key never enters the repository: the workflow reads `OPENROUTER_API_KEY` from the repository secrets, and the export reminds the user to add it.
- Only agents that use the `openrouter` provider can be exported.

### Accepted limits of the first version

These come from the code review of 2026-12-17 and were accepted by the user.

- **CR-1: a PR that only deletes files is not reviewed.** The engine sees no changed lines for deleted files, so the job passes with `no_findings`.
- **CR-3: a PR author with write access can change the agent manifest or the runner in the same PR.** The workflow runs from the PR's own branch, as for any `pull_request` workflow, so GitHub's trust boundary is "whoever can push to the repository". Forks and Dependabot are excluded. To close the gap, add a `CODEOWNERS` entry that requires review of `.devdigest/` and `.github/workflows/devdigest-review.yml` and enable "Require review from Code Owners" in branch protection. The export does not create it.
- **CR-5: a diff over GitHub's size limit makes the job red.** GitHub answers 406 for the PR diff, and the runner records a failed run, even if the large file is a lockfile. The runner does not work around the limit.
- **CR-11: reviews are lost after the 15-minute timeout.** The job is cancelled before it writes the artifact or posts, so finished reviews of earlier agents are lost, and a `cancelled` run is skipped by Refresh.

## Follow-up

- A way to update an installed runner or workflow from the studio.
- A runner for other targets than GitHub Actions (`target_type` is already stored).
- Move the duplicated diff-path helpers into `reviewer-core`.
