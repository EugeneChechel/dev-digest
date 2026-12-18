# agent-runner — `@devdigest/agent-runner`

The CI runner of **Export to CI** (spec `specs/server/M6-export-to-ci.md`). The studio bundles it
into one file and commits it to the user's repo as `.devdigest/runner.mjs`, next to the agent
manifests and the workflow `.github/workflows/devdigest-review.yml`. GitHub Actions runs it on each
pull request; it reviews the PR with every agent in `.devdigest/agents/`, posts the results and
writes a result artifact that the studio imports on Refresh. Why it is copied into the repo rather
than published as an action: [ADR 0006](../server/docs/adr/0006-ci-runner-copied-into-user-repo.md).

## Build

```sh
npm ci
npm run typecheck
npm run build                     # → dist/runner.mjs (one ESM file, Node 24)
node build.mjs --outfile <path>   # the same bundle somewhere else (used by a test)
```

- `build.mjs` (esbuild) aliases `@devdigest/shared` to `server/src/vendor/shared`,
  `@devdigest/reviewer-core` to `reviewer-core/src` and `zod` to reviewer-core's copy, and adds a
  `createRequire` banner because `openai` calls `require()` on Node built-ins.
- `dist/` is git-ignored. `scripts/dev.sh`, `scripts/e2e.sh` and the CI lanes build it; the API
  reads it from disk on every preview and export and answers 422 when it is missing.

## How it runs in Actions

checkout → Node 24 → `node .devdigest/runner.mjs --post-as <github_review|pr_comment|none>` →
upload of `devdigest-result.json` as `devdigest-result-<run_attempt>`, even after a failure.

1. Reads every `.devdigest/agents/*.yaml` (sorted) and validates it as `AgentManifest`.
2. Downloads the PR diff and drops excluded files (below). An empty result means `no_findings`
   for every agent, no model call and no post. A result above `DEVDIGEST_MAX_DIFF_KB` fails
   every agent with the size as the reason, also without a model call.
3. Reviews the PR once per agent with `reviewPullRequest` from reviewer-core. The PR title and body
   go only into the engine's untrusted block.
   Before the model call it looks for a result the Actions bot already posted on the PR with
   the same key (sha256 of the filtered diff, manifest, skills and post mode, kept in a hidden
   `<!-- devdigest-result … -->` first line). A match is reused: same verdict and findings
   count, cost 0, no new post, and a tripped gate still fails the job. This makes re-runs,
   rebases without changes and merges of the base branch free. Markers from other authors are
   ignored.
4. After all agents: posts each result, agents whose gate tripped last. A refused `APPROVE` is
   reposted as `COMMENT`; a review GitHub rejects because of an inline comment is reposted without
   inline comments; bodies are cut below GitHub's 65,536-character limit.

## Environment

| Variable | Required | Notes |
|---|---|---|
| `GITHUB_TOKEN`, `GITHUB_EVENT_PATH`, `GITHUB_REPOSITORY` | yes | set by Actions; without them, or without the PR head commit and repo id in the event, the runner exits 1 |
| `OPENROUTER_API_KEY` | for reviews | repo secret; without it every agent is `failed` with that reason |
| `GITHUB_API_URL`, `OPENROUTER_BASE_URL` | no | API endpoints (tests point them at local stubs) |
| `DEVDIGEST_MAX_DIFF_KB` | no | limit of the filtered diff (default 300); above it every agent fails without a model call |

Key and token values are masked as `***` in error texts, logs and the artifact.

## Excluded from review

`.devdigest/**`, the DevDigest workflow file, lockfiles in any folder (`package-lock.json`,
`npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `Cargo.lock`, `composer.lock`,
`Gemfile.lock`, `poetry.lock`, `uv.lock`, `go.sum`) and `*.min.js`, `*.min.css`, `*.map`, `*.snap`
(`src/run.ts` `isExcluded`). A section's path comes from its `+++`/`---`/`rename to` lines, and
quoted non-ASCII paths are decoded first (`src/diff-paths.ts`).

## Exit codes and artifact

- `0`: every agent succeeded and no gate tripped, or the PR has nothing to review.
- `1`: a gate tripped, a review or a post failed, the diff could not be read, there is no manifest,
  or the arguments or environment are wrong. Every agent is still processed first.

`devdigest-result.json` follows `CiResultArtifact` (one entry per agent with status, verdict,
findings count, cost and duration), plus the PR number, `repository_id` and `head_sha` from the
`pull_request` event; the studio refuses an artifact whose repo id or commit differs from the run
it was downloaded from. It holds no key or token. It is not written when there is no manifest.

## Layout

| File | Role |
|---|---|
| `src/main.ts` | entry: arguments, environment, real file system, GitHub and OpenRouter |
| `src/run.ts` | all logic with injected dependencies (tested from `server/test/ci-runner.test.ts`) |
| `src/github.ts` | three GitHub REST calls over `fetch` |
| `src/diff-paths.ts` | git path decoding, a copy of the helpers in `server/src/modules/evals/domain/draft.ts` |
| `build.mjs` | the bundle |

Tests live in `server/test/` (`ci-runner.test.ts`, `ci-runner-bundle.test.ts`), see
[TESTING.md](../TESTING.md). Known limits of the first version: ADR 0006.
