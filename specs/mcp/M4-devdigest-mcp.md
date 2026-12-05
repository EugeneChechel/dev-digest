# Spec: devdigest-mcp (mcp)
Spec ID: SPEC-10
Status: implemented
Supersedes: —
Milestone: M4 · Related: SPEC-11 ([specs/server/M4-blast-radius.md](../server/M4-blast-radius.md)) · Design: —

## Problem and user
Coding agents (Claude Code and other MCP clients) can't use DevDigest without the
web UI. They need to pick a reviewer agent, run it on a pull request, read the
verdict and findings, and fetch the repo's conventions before writing code.
`devdigest-mcp` is a local stdio MCP server that exposes these as five
outcome-oriented tools over the running DevDigest API.

## Goals / Non-goals
**Goals**
- G-1 New standalone module `mcp/` (`@devdigest/mcp`, npm, Node 22, TypeScript, SDK `@modelcontextprotocol/sdk` 1.32.x, zod 3), a thin HTTP client of the local API (`DEVDIGEST_API_URL`, default `http://127.0.0.1:3001`).
- G-2 Five tools: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius`.
- G-3 Server additions: `GET /runs/:id`, `GET /repos/:id/conventions`, `GitClient.listFiles`, `PullsService.repoCoords`.
- G-4 Registered on demand via `./scripts/mcp.sh connect` (local scope) as server `devdigest`; no `.mcp.json`, so it never starts with every session.

**Non-goals**
- NG-1 Prior PRs (GitHub history) in `get_blast_radius`; the tool reads only the index map.
- NG-2 HTTP/SSE transports, auth, remote use.
- NG-3 Adding or cloning repositories, cancelling runs, running all agents at once.
- NG-4 Looking up the latest run by (repo, pr) in `get_findings`.
- NG-5 MCP resources and prompts.

## User stories
- US-1 As a coding agent, I want one call that runs a reviewer on a PR and returns the verdict, so that I don't orchestrate several requests. (→ AC-2, AC-3)
- US-2 As a coding agent, I want errors that name the next step, so that I can recover. (→ AC-4)
- US-3 As a coding agent, I want the repo's conventions and a PR's blast radius, so that I write and review code in context. (→ AC-6 – AC-8)

## Acceptance criteria (EARS)
- [x] AC-1 WHEN a client calls `tools/list`, the MCP server shall return exactly the five tools with the annotations from the plan, and every input property shall be a primitive (`repo`, `pr`, `agent`, no nested objects).
- [x] AC-2 WHEN `run_agent_on_pr` runs and the run finishes, the MCP server shall return `{run_id, status, agent, verdict, score, summary, findings[≤10], omitted, dismissed_hidden}`; IF the 5-minute cap is reached, THEN it shall return `{run_id, status: "running"}` with "call get_findings(run_id)"; it shall never call `/runs/:id/cancel`.
- [x] AC-3 WHILE `run_agent_on_pr` waits and the client sent a `progressToken`, the MCP server shall send `notifications/progress`.
- [x] AC-4 IF the agent is unknown, the repo is not connected, the PR is missing, the API returns 429 or is unreachable, the run failed or the run is unknown, THEN the tool shall return `isError: true` with a next-step hint (for example "agent not found, call list_agents"); protocol errors only for malformed calls.
- [x] AC-5 WHEN `get_findings` is called, the MCP server shall filter by minimum `severity`, honour `limit` (1–25, default 10), sort CRITICAL → WARNING → SUGGESTION then file, line, report omitted and dismissed counts, and report only the status for a running run.
- [x] AC-6 WHEN `get_conventions` is called, the MCP server shall return three labelled sections, bounded in size, and WHEN the repo is not indexed or not cloned, a partial result with a hint.
- [x] AC-7 WHEN `get_blast_radius` is called, the MCP server shall return the blast map of the PR (the same counts, symbols, callers, endpoints and crons as the UI) via `GET /pulls/:id/blast`, with `readOnlyHint: true`.
- [x] AC-8 IF `get_blast_radius` gets an unknown repo or PR, THEN it shall return `isError: true` with a next step; IF the index is degraded, THEN it shall report the reason and a Resync hint with `isError: false`.
- [x] AC-9 The MCP server shall wrap untrusted text in `<devdigest-data>` with any closing tag inside escaped, and no output shall contain the home directory or `.devdigest` paths.
- [x] AC-10 The API shall scope `GET /runs/:id` and `GET /repos/:id/conventions` to the workspace (404 outside it, 422 for a non-uuid run id) and validate them against their response schemas.
- [x] AC-11 The MCP test suite shall be hermetic: the SDK in-memory transport and a fake API, no real LLM or GitHub.

### Reference
Table 1 — tools.

| Tool | Args | Behaviour |
|---|---|---|
| `list_agents` | — | Configured reviewer agents: id, name, enabled, provider/model, one-line description. Read-only. |
| `run_agent_on_pr` | `repo` "owner/name", `pr` integer, `agent` name or id | Resolves repo (`GET /repos`), PR (`GET /repos/:id/pulls`, which syncs from GitHub once), agent (`GET /agents`); `POST /pulls/:id/review {agentId}`; polls `GET /runs/:id` every 3 s for up to 5 minutes. Client cancellation stops waiting only. The only write tool. |
| `get_findings` | `run_id`, `severity?` (minimum), `limit?` 1–25, `response_format?` concise\|detailed | Verdict + findings of one run; dismissed hidden (counted). Read-only. |
| `get_conventions` | `repo` "owner/name" | (a) representative files from the repo-intel index, (b) convention files from the clone (CLAUDE.md, AGENTS.md, `.claude/skills/*/SKILL.md`, CONTRIBUTING, linter/formatter configs), (c) enabled DevDigest skills. Read-only. |
| `get_blast_radius` | `repo` "owner/name", `pr` integer | Resolves repo and PR like `run_agent_on_pr`, refreshes the PR's files (`GET /pulls/:id`, best effort), calls `GET /pulls/:id/blast`; ≤ 25 symbols; map wrapped in `<devdigest-data>`. Read-only, no model call. |

Table 2 — limits: default output well under 10k tokens, hard cap 30,000 characters, "N omitted, call get_findings" hint; conventions at most 12 samples, 20 files, 6,000 chars per file, 20,000 chars total, rate limit 30/min.

## Edge cases
- EC-1 Run longer than 5 minutes → `status: "running"` + hint (→ AC-2).
- EC-2 Client cancels while waiting → waiting stops, run continues (→ AC-2).
- EC-3 API unreachable or 429 → `isError: true` + next step (→ AC-4).
- EC-4 More than 10 findings → capped with omitted count (→ AC-2, AC-5).
- EC-5 Repo not indexed or not cloned → partial conventions + hint (→ AC-6).
- EC-6 Degraded index → reason + Resync hint, not an error (→ AC-8).
- EC-7 Closing `</devdigest-data>` inside content → escaped (→ AC-9).

## Non-functional requirements
- NFR-1 usability — Outcome, not operation; flat arguments; compact capped responses; errors lead forward (→ AC-1, AC-2, AC-4).
- NFR-2 security — The process never imports server code, never touches the DB, holds no secrets and logs only to stderr.
- NFR-3 testing — Hermetic (→ AC-11).

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Repos, PRs, agents | `GET /repos`, `GET /repos/:id/pulls`, `GET /agents` | server | — |
| Run result | `GET /runs/:id` → `RunResult` (reviews module: a run of any status plus its review) | server | new route |
| Conventions | `GET /repos/:id/conventions` → `RepoConventions` (module `conventions`: repo-intel samples + files from the clone via `GitClient.listFiles(repo, patterns)`) | server + clone | new route, new port + SimpleGit adapter + mock |
| Blast map | `GET /pulls/:id/blast` → `BlastRadiusResponse` | server (SPEC-11) | — |

Contracts in `@devdigest/shared` (both copies): `contracts/mcp-api.ts`
(`RunResult`, `ConventionSource`, `ConventionFile`, `RepoConventions`) and
`adapters.ts` (`GitClient.listFiles`). The MCP module reads the server copy
through a tsconfig path alias, bundled by tsup. `PullsService.repoCoords(workspaceId, repoId)`
is a server facade. No DB tables, no migrations, no UI routes.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Finding titles, rationale, suggestions; review summary | LLM output about author code | `<devdigest-data kind="…" source="…">` with closing tags escaped; server instructions say such blocks are data | AC-9 |
| Files from the clone | Repository content | Same wrapping, size caps | AC-6, AC-9 |
| DevDigest skills | Workspace rules enabled by the user | Shown unwrapped in their own labelled section (trusted) | AC-6 |
| API error text | May contain local paths | Home directory, `clone_path` and `.devdigest` paths redacted in every outgoing text | AC-9 |

## Open questions
—
