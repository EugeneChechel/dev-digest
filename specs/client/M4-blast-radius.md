# Spec: Blast Radius (client)
Spec ID: SPEC-12
Status: implemented
Supersedes: —
Milestone: M4 · Related: SPEC-11 ([specs/server/M4-blast-radius.md](../server/M4-blast-radius.md)) · Design: `blast.jsx` (tree + graph), artboard "PR Detail · Overview (Brief)"

## Problem and user
On a pull request's Overview tab the reviewer can't see what else the diff can
affect. The page should show changed symbols, their callers as clickable
`file:line` links to GitHub, and the HTTP endpoints and crons behind them,
without a model call.

## Goals / Non-goals
**Goals**
- G-1 A "Blast radius" card in the right column of the PR Brief grid (Overview tab), next to the Intent card.
- G-2 Tree (default) and dependency-free SVG Graph views, empty and degraded states with Resync.
- G-3 A "Prior PRs touching these files" accordion.

**Non-goals**
- NG-1 Editing or recomputing the index from the card beyond Resync.
- NG-2 Persisting the Tree / Graph choice in the URL.

## User stories
- US-1 As a reviewer, I want a summary and a per-symbol tree of callers, endpoints and crons, so that I judge impact quickly. (→ AC-1 – AC-3)
- US-2 As a reviewer, I want a graph view, so that I see the shape of the impact. (→ AC-4)
- US-3 As a reviewer, I want an honest degraded state with Resync, so that I can repair the index. (→ AC-5, AC-6)
- US-4 As a reviewer, I want prior PRs that touched these files, so that I see history. (→ AC-7)

## Acceptance criteria (EARS)
- [x] AC-1 The Overview tab shall show the Blast radius card with a summary row: symbols, callers (with the indirect count), endpoints and cron counts from `stats`.
- [x] AC-2 The Tree view shall list every downstream symbol as a collapsible row with "N callers", its callers as `file:line` links to `githubBlobUrl(repoFullName, ref ?? base branch, file, line)` plus the caller name, indirect callers (depth 2) nested under the caller they go through and marked "via …", endpoint chips beneath and cron chips on a separate row, a note when a symbol hit the server's caller cap, and a line counting changed symbols without callers.
- [x] AC-3 The Tree view shall order symbols by rank, open the first one, and let the user collapse and expand each.
- [x] AC-4 WHEN the user switches to Graph, the card shall render a dependency-free SVG (changed symbols → direct callers → indirect callers → endpoints / crons) with a legend and caller nodes linking to GitHub; IF there is nothing downstream, THEN the Tree / Graph toggle shall be hidden.
- [x] AC-5 IF there are no downstream callers, THEN the card shall show "no downstream callers"; IF the changed files have no indexed symbols, THEN "no indexed symbols in the changed files".
- [x] AC-6 WHILE the response is degraded, the card shall show a separate "Index incomplete" badge with the reason and, unless repo-intel is turned off, a Resync button; WHEN the user clicks Resync, the client shall call `POST /repos/:id/resync`, poll `GET /repos/:id/index-state` until the index is rewritten, then refetch the map.
- [x] AC-7 The "Prior PRs touching these files" accordion shall show a count badge and rows with #number (link to the PR), title, author, merge date and overlapping files; IF GitHub is unavailable, THEN it shall show a message.
- [x] AC-8 The card shall take all copy from `messages/en/blast.json`, and `pnpm arch` shall be green.

## Edge cases
- EC-1 Nothing downstream → message, no toggle (→ AC-4, AC-5).
- EC-2 No indexed symbols → message (→ AC-5).
- EC-3 Degraded with repo-intel off → badge without Resync (→ AC-6).
- EC-4 `ref` missing → link to the base branch (→ AC-2).
- EC-5 Symbol at the caller cap → note (→ AC-2).
- EC-6 GitHub unavailable for history → message, map still shown (→ AC-7).

## Non-functional requirements
- NFR-1 cost — No model call.
- NFR-2 i18n — All copy in `messages/en/blast.json` (→ AC-8).
- NFR-3 architecture — Data hooks in `src/lib/hooks/blast.ts`: `useBlastRadius(prId)`, `usePriorPrs(prId)`, `useResyncBlast(repoId, prId)`; graph without a chart dependency.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Blast map | `GET /pulls/:id/blast` → `BlastRadiusResponse` | server (SPEC-11), repo-intel index | — |
| Prior PRs | `GET /pulls/:id/history` → `PriorPrsResponse` | GitHub via server | — |
| Index state | `GET /repos/:id/index-state` | server | polled after Resync |
| Resync | `POST /repos/:id/resync` | server | — |

Types (`BlastRadiusResponse`, `BlastDegradedReason`, `PriorPrsResponse`) are
type-only imports from `@devdigest/shared`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Symbol names, file paths, PR titles and authors | Author / third-party text | Rendered as text through React; links built only with `githubBlobUrl` | AC-2, AC-7 |

## Open questions
—
