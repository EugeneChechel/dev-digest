# Spec: Smart Diff (server)
Spec ID: SPEC-08
Status: implemented
Supersedes: —
Milestone: M4 · Related: SPEC-09 ([specs/client/M4-smart-diff.md](../client/M4-smart-diff.md)) · Design: `diff.jsx` (Reviewer-Ordered Diff)

## Problem and user
Reviewers read a PR faster when the files that carry the change come first and
generated or lock files get out of the way. The server classifies every changed
file by **role** and returns the PR's files grouped in a fixed order, with the
lines that carry review findings. It derives this deterministically from data it
already has and never calls a model, so it works before the first review.

## Goals / Non-goals
**Goals**
- G-1 A pure classifier `classifyFile(path)` and grouping `buildSmartDiff(files, findings)` with no HTTP, DB or model dependency, reusable later (L08) as a prompt pre-filter.
- G-2 `GET /pulls/:id/smart-diff` → `SmartDiffResponse`.
- G-3 `SmartDiffRole` gains `tests` and `docs`.

**Non-goals**
- NG-1 Real `split_suggestion` logic (`too_big` is always `false`, no proposed splits).
- NG-2 `pseudocode_summary`.
- NG-3 Any change to `reviewer-core` or to the review run.

## User stories
- US-1 As a reviewer, I want the PR's files grouped by role in a fixed order, so that I read the change first. (→ AC-1, AC-2, AC-4)
- US-2 As a reviewer, I want to know which lines carry findings, so that the diff shows review results. (→ AC-3, AC-7)

## Acceptance criteria (EARS)
### P1
- [ ] AC-1 WHEN a client calls `GET /pulls/:id/smart-diff`, the API shall return five groups in `ROLE_ORDER` core → tests → wiring → docs → boilerplate, including empty groups with `files: []`.
- [ ] AC-2 The classifier shall put lock files (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `*.lock`) in boilerplate.
- [ ] AC-3 WHEN a review run has produced a non-dismissed finding in a file, the API shall include that finding's `start_line` in the file's `finding_lines`.

### P2
- [ ] AC-4 The classifier shall take its patterns and role order from one constants file (`smart-diff/constants.ts`: `ROLE_ORDER`, `ROLE_RULES`), covered by a path → role table test that includes the three edge cases in Reference table 1.
- [ ] AC-5 The route shall declare `SmartDiffResponse` as its response schema and its body shall parse with it; `SmartDiffRole` shall be extended identically in both vendored copies.
- [ ] AC-6 WHEN a user views Smart Diff, the server shall make no model call (the service has no LLM dependency; the route test asserts the mock provider recorded no calls) and no write.
- [ ] AC-7 The API shall exclude dismissed findings from `finding_lines` (accepted findings count), sort and de-duplicate them, and set `split_suggestion = { too_big: false, total_lines: Σ(additions + deletions), proposed_splits: [] }`.
- [ ] AC-8 WHEN the PR has no reviews, the API shall return all `finding_lines` empty.
- [ ] AC-9 IF the PR is unknown or outside the workspace, THEN the API shall return 404; IF the id is not a uuid, THEN 422.
- [ ] AC-10 The API shall keep the GitHub order of files inside a group.

### Reference
Table 1 — classifier (first match wins). Paths are repo-relative with `/`. A pattern without `/` matches the basename at any depth; a pattern starting with `**/` matches at any depth; any other pattern with `/` is anchored at the repo root. Case-sensitive.

| # | Role | Patterns |
|---|------|----------|
| 1 | boilerplate | `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/**`, `build/**`, `**/__snapshots__/**`, `*.snap`, `*.generated.*`, `*.min.js` |
| 2 | tests | `**/*.test.ts`, `**/*.test.tsx`, `**/*.it.test.ts`, `**/*.spec.ts`, `**/test/**`, `**/tests/**`, `**/__tests__/**`, `e2e/**` |
| 3 | wiring | `index.ts` / `index.js` barrels, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`, `docker-compose*.yml`, `.github/**`, `.claude/**` |
| 4 | docs | `**/*.md`, `docs/**`, `README*`, `CHANGELOG*`, `LICENSE` |
| 5 | core | everything else |

Required edge cases: `src/__tests__/__snapshots__/x.snap` → boilerplate; `.claude/skills/security/SKILL.md` → wiring; `e2e/README.md` → tests.

## Edge cases
- EC-1 Snapshot under `__tests__` → boilerplate, not tests (→ AC-4).
- EC-2 Markdown under `.claude/` → wiring, not docs (→ AC-4).
- EC-3 `e2e/README.md` → tests (→ AC-4).
- EC-4 PR with no reviews → empty `finding_lines` (→ AC-8).
- EC-5 Dismissed finding → excluded; accepted → included (→ AC-7).
- EC-6 Two findings on one line → one entry (→ AC-7).
- EC-7 Role with no files → empty group still present (→ AC-1).

## Non-functional requirements
- NFR-1 cost — No model call and no write per request (→ AC-6).
- NFR-2 performance — No GitHub call: files are the persisted `pr_files` rows.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| PR files | `pr_files` rows, the same that `GET /pulls/:id` serves and refreshes | server DB (synced from GitHub) | Smart Diff never calls GitHub |
| Finding anchors | `reviews` repository `findingAnchorsForPull(prId)`: file, start line, dismissed flag of every finding of every review of the PR | server DB | all runs of all agents |

Module interaction: new onion module `src/modules/smart-diff/` (owns no table:
`constants.ts`, `helpers.ts`, `ports.ts`, `service.ts`, `routes.ts`), wired as
`container.smartDiff`. Contracts: `contracts/brief.ts`
`SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])` in both
copies (identical `brief.ts`); `SmartDiffFile`, `SmartDiffGroup`, `SmartDiff` and
`SmartDiffResponse` (`contracts/review-api.ts`) unchanged. The client (SPEC-09)
reads the route.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| File paths from the PR | Author-controlled names | Treated as strings for pattern matching only; never executed or used as file-system paths | AC-4 |

## Open questions
—
