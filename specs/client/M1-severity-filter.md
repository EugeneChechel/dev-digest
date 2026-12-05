# Spec: Severity counters & filter on findings (client)
Spec ID: SPEC-03
Status: implemented
Supersedes: —
Milestone: M1 · Related: — · Design: —

## Problem and user
On the PR page → Agent runs → Review runs, an expanded run lists its findings as
cards. To know how many are critical, a reviewer has to scroll and count. A row
of per-severity counters ("3 CRITICAL · 5 WARNING · 2 SUGGESTION") above the list
shows the distribution at once, and clicking a level filters the list to it.

## Goals / Non-goals
**Goals**
- G-1 A `SeverityCounters` row in the `FindingsPanel` toolbar (body of `ReviewRunAccordion`), left of "Hide low confidence".
- G-2 Click-to-filter by one severity, pure client-side over the findings the panel already has.

**Non-goals**
- NG-1 Persisting the filter in the URL or across runs.
- NG-2 The Findings icons + hover popover on the PR list (existing, untouched).
- NG-3 Changing "N blockers" in the accordion header (unaccepted CRITICAL), which is a different number.

## User stories
- US-1 As a reviewer, I want per-severity counts for a run, so that I see the distribution without scrolling. (→ AC-1, AC-2)
- US-2 As a reviewer, I want to click a severity to see only those findings, so that I can triage the critical ones first. (→ AC-3 – AC-7)

## Acceptance criteria (EARS)
- [x] AC-1 WHILE a review run is expanded, the findings panel shall show counters for all three levels (`CRITICAL`, `WARNING`, `SUGGESTION`) with colours and icons from `SEV` (`@devdigest/ui`).
- [x] AC-2 The findings panel shall count, per level, the findings in the current list (after "Hide low confidence"), so the numbers match what is shown.
- [x] AC-3 WHEN the user clicks a level, the findings panel shall list only that level's findings and fill the active counter with its `SEV` colour while the other two are muted (independent of hover).
- [x] AC-4 WHEN the user clicks another level, the findings panel shall move the selection to it; WHEN the user clicks the active level again, the findings panel shall clear the filter and restore the full list.
- [x] AC-5 WHILE a severity filter and "Hide low confidence" are both on, the findings panel shall apply both conditions (AND).
- [x] AC-6 IF a level has 0 findings, THEN the findings panel shall show `0` for it without breaking the row and shall not make it clickable.
- [x] AC-7 IF nothing is left after filtering, THEN the findings panel shall show its existing empty state.
- [x] AC-8 WHEN the user clicks a counter, the client shall issue no network request (pure state; covered by tests with no fetch).
- [x] AC-9 WHEN a finding is accepted or dismissed, the findings panel shall keep the counts in sync without a reload (accept/dismiss does not remove findings).

## Edge cases
- EC-1 Level with zero findings → `0`, not clickable (→ AC-6).
- EC-2 Filter + hide-low-confidence leave nothing → existing empty state (→ AC-7).
- EC-3 Hide-low-confidence toggled while a level is active → counts and list follow the current list (→ AC-2, AC-5).
- EC-4 Accept/dismiss while filtered → counts unchanged (→ AC-9).

## Non-functional requirements
- NFR-1 cost — No new route, table, request or model call (→ AC-8).
- NFR-2 i18n — Labels in `messages/en/prReview.json`.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Findings of a run | `usePrReviews` → `GET /pulls/:id/reviews` | server | already loaded by the panel |
| Severity | `FindingRecord.severity` (`Severity` = CRITICAL \| WARNING \| SUGGESTION) | `@devdigest/shared` | no contract change |

## Untrusted inputs
— Only severity enums and counts are rendered by this feature.

## Open questions
—
