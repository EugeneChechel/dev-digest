# Spec: Smart Diff (client)
Spec ID: SPEC-09
Status: implemented
Supersedes: —
Milestone: M4 · Related: SPEC-08 ([specs/server/M4-smart-diff.md](../server/M4-smart-diff.md)) · Design: `diff.jsx` (Reviewer-Ordered Diff), artboard "PR Detail · Files changed (diff)"

## Problem and user
On the PR page, the **Files changed** tab lists files in GitHub order, and agent
findings are visible only on the Agent runs tab. Smart Diff groups the files by
role so the change itself comes first, and shows review results inside the diff:
which groups and files have findings, and each finding right under the line it
is about.

## Goals / Non-goals
**Goals**
- G-1 `DiffTab` (`src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/`): Smart order / Original order toggle, role groups (`_components/SmartDiffGroup`), the "review not run yet" state, finding comments wired to the route's `FindingCard` and `useFindingAction()`.
- G-2 `src/components/diff-viewer/`: an optional `findings` API next to `commenting` (file severity dot, finding comments under lines, severity stripe and label, off-patch block); without it the viewer behaves exactly as before.
- G-3 Live update after a run without a page reload.

**Non-goals**
- NG-1 Real split suggestions and `pseudocode_summary`.
- NG-2 Any change to the Agent runs tab, `FindingCard`, `FindingsPanel` or `reviewer-core`.
- NG-3 Persisting the order toggle in the URL.

## User stories
- US-1 As a reviewer, I want files grouped by role with noise collapsed, so that I read the core change first. (→ AC-1 – AC-3, AC-7)
- US-2 As a reviewer, I want findings inside the diff, so that I don't switch tabs. (→ AC-4 – AC-6, AC-10 – AC-14)
- US-3 As a reviewer, I want counters to update after a run, so that I see new results immediately. (→ AC-18)

## Acceptance criteria (EARS)
### P1
- [ ] AC-1 WHILE Smart order is on (the default), the Files changed tab shall render five group headers in the order Core → Tests → Wiring → Docs → Boilerplate, each with its role label and "N files".
- [ ] AC-2 The Files changed tab shall list a lock file in the Boilerplate group.
- [ ] AC-3 WHEN the tab opens, the Files changed tab shall collapse Docs and Boilerplate and open the other groups; files in open groups shall follow `AUTO_EXPAND_MAX_LINES`.
- [ ] AC-4 WHEN the PR has reviews, each group header shall show a dot and the number of files in the group with at least one non-dismissed finding (files, not findings) before "N files"; the dot shall have the group's highest severity and be muted at 0.
- [ ] AC-5 WHEN a file has non-dismissed findings, its file card shall show a dot (no number) before the path, coloured by the file's highest severity, separate from the GitHub comment counter.
- [ ] AC-6 The diff viewer shall render a finding comment (the Agent-runs `FindingCard`: severity, title, rationale, suggestion, Accept/Dismiss), expanded by default, under the code line `RIGHT:${start_line}`.
- [ ] AC-7 WHEN the user switches to Original order, the Files changed tab shall show the flat GitHub-ordered list without group headers, and finding markers and comments shall still apply.

### P2
- [ ] AC-8 The classifier patterns and order shall live in one server constants file with a table test (SPEC-08 AC-4).
- [ ] AC-9 The route shall be contract-valid and the role enum shall be extended in both shared copies (SPEC-08 AC-5).
- [ ] AC-10 WHEN a user views Smart Diff, the client shall trigger no model call.
- [ ] AC-11 The diff viewer shall give a line with a finding a left severity stripe and a right-hand label: CRITICAL → "blocker", WARNING → "warning", SUGGESTION → "suggestion", coloured with the `SEV` tokens (`crit`, `warn`, `sugg`).
- [ ] AC-12 WHEN the user accepts or dismisses a finding comment, the client shall update its state and the counters; dismissed findings shall render muted and not count.
- [ ] AC-13 IF a finding's start line is not in the patch, THEN the diff viewer shall render it in a block at the end of the file.
- [ ] AC-14 WHILE comments are hidden (the existing Show/Hide toggle, starts hidden), the diff viewer shall hide GitHub threads and finding comments alike, while dots, counters, stripes and labels stay visible.

### P3
- [ ] AC-15 WHILE the user scrolls a group's files, the group header shall stay visible (sticky below the PR header).
- [ ] AC-16 WHEN the user clicks a finding comment's header, the diff viewer shall collapse it to one line.
- [ ] AC-17 IF the PR has no reviews, THEN the group headers shall show "Review not run yet" instead of the counters.
- [ ] AC-18 WHEN a review run finishes, the client shall update counters, dots and comments without a page reload (reviews hooks invalidate smart-diff together with `["reviews", prId]`).
- [ ] AC-19 IF the smart-diff response doesn't list a file, THEN the Files changed tab shall put it into Core.

## Edge cases
- EC-1 No reviews → "Review not run yet" (→ AC-17).
- EC-2 Finding outside the patch → end-of-file block (→ AC-13).
- EC-3 Dismissed finding → muted, not counted (→ AC-12).
- EC-4 File missing from the smart-diff response → Core (→ AC-19).
- EC-5 Comments hidden → markers still visible (→ AC-14).
- EC-6 Group with zero findings → muted dot (→ AC-4).

## Non-functional requirements
- NFR-1 cost — No model call (→ AC-10).
- NFR-2 i18n — `prReview.smartDiff.*`, `prReview.diffTab.*`, `shell.diffViewer.*`.
- NFR-3 architecture — Data via `src/lib/hooks/smart-diff.ts` (`useSmartDiff`, `smartDiffKeys`); the role order is mirrored at runtime in `src/lib/smart-diff.ts`; shared types are type-only imports.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Role groups | `GET /pulls/:id/smart-diff` → `SmartDiffResponse` | server (SPEC-08) | no model |
| Findings | `GET /pulls/:id/reviews` → `ReviewRecord[]` | server | all reviews, all runs of all agents |
| Files, patches | `PrDetail`, `PrFile` | server | UI route `/repos/:repoId/pulls/:number?tab=diff` unchanged |

Types (type-only): `SmartDiff`, `SmartDiffRole`, `FindingRecord`, `Severity`,
`PrDetail`, `PrFile` from `@devdigest/shared`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Finding text (title, rationale, suggestion) | LLM output about author code | Rendered through the existing `FindingCard`, unchanged | AC-6 |

## Open questions
—
