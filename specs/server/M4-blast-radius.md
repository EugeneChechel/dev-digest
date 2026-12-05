# Spec: Blast Radius (server)
Spec ID: SPEC-11
Status: implemented
Supersedes: —
Milestone: M4 · Related: SPEC-12 ([specs/client/M4-blast-radius.md](../client/M4-blast-radius.md)), SPEC-10 ([specs/mcp/M4-devdigest-mcp.md](../mcp/M4-devdigest-mcp.md)) · Design: `blast.jsx` (Blast Radius tree + graph)

## Problem and user
A reviewer sees the diff but not what else in the repository the change can hit.
Blast Radius answers "what else can this diff affect?": the symbols declared in
the changed files, who imports or calls them (file:line), and which HTTP endpoints
and crons depend on that code. repo-intel already computes this data when the repo
is indexed. This feature only reads it: it never parses the repository again and
never calls a model.

## Goals / Non-goals
**Goals**
- G-1 `GET /pulls/:id/blast`: the impact map from the repo-intel index, with honest degradation.
- G-2 repo-intel facade `getBlastRadius`: breadth-first callers up to `BFS_DEPTH` from the persistent index.
- G-3 `GET /pulls/:id/history`: merged PRs that touched the same files, from GitHub.

**Non-goals**
- NG-1 Traversal deeper than `BFS_DEPTH`, or through unresolved (NULL `decl_file`) references.
- NG-2 An LLM-written summary or notes for prior PRs.
- NG-3 Recomputing the index on request (Resync stays `POST /repos/:id/resync`).

## User stories
- US-1 As a reviewer, I want the changed symbols with their callers, endpoints and crons, so that I see the impact of a PR. (→ AC-1 – AC-3)
- US-2 As a reviewer, I want to know when the index is incomplete, so that I don't trust a partial map blindly. (→ AC-4)
- US-3 As a reviewer, I want prior PRs that touched the same files, so that I see history and likely owners. (→ AC-7, AC-8)

## Acceptance criteria (EARS)
- [x] AC-1 WHEN a client calls `GET /pulls/:id/blast`, the API shall take the PR's persisted changed files, call `repoIntel.getBlastRadius(repoId, files)` exactly once, and map the flat `BlastResult` into `BlastRadiusResponse` per Reference table 1, validated against `BlastRadiusResponse` and `BlastRadius` (a unit test covers the mapping).
- [x] AC-2 IF the PR is outside the workspace, THEN `GET /pulls/:id/blast` shall return 404; IF the id is not a uuid, THEN 422.
- [x] AC-3 The facade shall walk callers breadth-first up to `BFS_DEPTH` (2) over resolved references only, without revisiting a caller (cycle-safe, deduped), excluding the declaring file at every hop, with at most two index queries per hop, capping callers per symbol across all depths (direct callers first) and returning `indexedSha`.
- [x] AC-4 The facade shall report `flag_off` (repo-intel disabled), `no_data` (no index row or unreadable), `index_failed` or the row's degraded reason (failed or degraded index), and `index_partial` (partial index; data still returned), and shall never throw.
- [x] AC-5 The facade shall serve only the persistent index and shall never read the clone.
- [x] AC-6 The blast path shall have no LLM dependency, and each request shall write one `info` log line: source `repo-intel-index`, file / symbol / caller counts, degraded, reason.
- [x] AC-7 WHEN a client calls `GET /pulls/:id/history`, the API shall return merged PRs that touched the PR's changed files (top 20 files by churn, 10 commits per file) on the PR's base branch via `GitHubClient.listMergedPullsTouching`, excluding the PR itself, grouped by PR, sorted by overlap then merge date, at most 10, with empty `notes`.
- [x] AC-8 IF no GitHub token is configured, THEN `GET /pulls/:id/history` shall return 400 `github_unavailable`; IF GitHub fails, THEN 502.
- [x] AC-9 The API shall cap `GET /pulls/:id/history` at 30 requests per minute (tested with rate limiting on).
- [x] AC-10 WHEN the walk runs against a real Postgres index, the facade shall return depth-2 callers with `via`, stop at `BFS_DEPTH`, survive an import cycle and attribute endpoints of depth-2 caller files.
- [x] AC-11 The tests shall be hermetic (mock GitHub client, injected repo-intel facade).

### Reference
Table 1 — flat → grouped mapping:
- callers grouped by `viaSymbol` (the changed symbol they reach) into `downstream`, each keeping its `depth` (1 = direct, 2 = caller of a caller) and `via`;
- a caller in the file that declares the symbol is dropped;
- each group capped at `max_callers_per_symbol` (repo-intel `MAX_CALLERS_PER_SYMBOL`, injected, never a literal);
- endpoints / crons per group from `factsByFile` of the group's caller files at every depth;
- groups ordered by rank (max caller file_rank), then caller count, then name;
- `stats` and a `summary` string built from numbers (no model);
- `degraded` + `reason` passed through from the facade; `ref` = indexed commit.

## Edge cases
- EC-1 Import cycle → no revisit (→ AC-3, AC-10).
- EC-2 Caller in the declaring file → dropped (→ AC-3, Reference table 1).
- EC-3 Symbol with many callers → capped (→ AC-3).
- EC-4 repo-intel off / no index / failed / partial index → reason, never an exception (→ AC-4).
- EC-5 No GitHub token → `github_unavailable` (→ AC-8).
- EC-6 Unresolved reference → not traversed (→ NG-1).

## Non-functional requirements
- NFR-1 cost — No model call on the blast path (→ AC-6).
- NFR-2 performance — One facade call per request; at most two index queries per BFS hop (→ AC-1, AC-3).
- NFR-3 observability — One info log line per blast request (→ AC-6).
- NFR-4 rate-limit — 30/min on history (→ AC-9).

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Changed files | persisted `pr_files` of the PR | server DB | — |
| Symbols, callers, facts | repo-intel persistent index via `getBlastRadius` | repo-intel index at `indexedSha` | never the clone |
| Prior PRs | `GitHubClient.listMergedPullsTouching(repo, branch, paths, perPath)` (Octokit GraphQL + mock) | GitHub | needs a token |

Module interaction: new module `src/modules/blast/` (`types`, `constants`,
`helpers`, `ports`, `service`, `routes`), wired as `container.blast`, registered
in `modules/index.ts`. Contracts in `@devdigest/shared` (both copies):
`contracts/review-api.ts` (`BlastDegradedReason`, `BlastStats`, `BlastFileFacts`,
`BlastCallerHop`, `BlastDownstream`, `BlastRadiusResponse` extends `BlastRadius`,
`PriorPrsResponse` = `PrHistory`) and `adapters.ts` (`PrFileTouch`,
`GitHubClient.listMergedPullsTouching`). No DB tables, no migrations. Consumers:
the client card (SPEC-12) and the MCP `get_blast_radius` tool (SPEC-10).

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Symbol names, file paths from the index | Author-controlled code | Returned as data in a validated response; no model sees them here | AC-1 |
| Prior PR titles and authors from GitHub | Third-party text | Returned as data in a validated response | AC-7 |

## Open questions
—
