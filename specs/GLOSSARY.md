# Glossary

Domain terms for DevDigest specs. Use these words for the `<system>` and the objects
in EARS criteria, so every spec names the same thing the same way. Values in
`code` come from `@devdigest/shared` contracts. A new term is added here (one row,
alphabetical within its group) in the same change as the spec that needs it.

## Actors and systems (the `<system>` in EARS)

| Term | Meaning |
|---|---|
| the API | The local Fastify server (`server/`) as seen through its HTTP routes. |
| the run executor | The server part that executes one agent run: loads the diff and context, calls the review engine, stores the result. |
| the review engine | `reviewer-core`: turns a diff and context into a prompt, calls the model, returns grounded findings. |
| the MCP server | `devdigest-mcp`: the local stdio server that exposes DevDigest to coding agents as tools. |
| the `<page>` / the `<card>` | A named UI surface of the web client, e.g. the PR page, the Blast radius card, the INTENT card. |
| the Project Context page | The repo-scoped studio page that lists the repo's Markdown files, previews one read-only and attaches it to agents or skills. |
| reviewer | The human who reviews a PR in DevDigest. |
| workspace user | Any user of the workspace who configures agents, skills and settings. |
| coding agent | An MCP client (for example Claude Code) that calls the MCP server. |

## Domain objects

| Term | Meaning |
|---|---|
| repo | A GitHub repository connected to the workspace, optionally cloned and indexed. |
| PR | A pull request of a connected repo, synced from GitHub; `PrStatus`: `needs_review`, `reviewed`, `stale`, `open`, `closed`, `merged`. |
| agent | A configured reviewer: prompt, model, linked skills, enabled flag. |
| skill | A reusable, text-only block of review instructions linked to agents; `SkillType`: `rubric`, `convention`, `security`, `custom`. Trusted, never executed. |
| run | One agent reviewing one PR once; status `running`, `done`, `failed` or `cancelled`. |
| round | All runs created by one review request on a PR; shares one `round_id`. |
| review | The result of a run: `Verdict` (`approve`, `request_changes`, `comment`), score, summary and findings. |
| finding | One issue a review reports: `Severity` (`CRITICAL`, `WARNING`, `SUGGESTION`), file and line, title, rationale, suggestion. A reviewer may accept or dismiss it. |
| blocker | An unaccepted `CRITICAL` finding. |
| trace | The recorded inside of a run: prompt assembly, tool calls, stats (tokens, cost), intent call. |
| intent | The derived purpose of a PR (motivation, scope, risk areas) with `IntentConfidence` `high` / `medium` / `low`, sources and an inferred flag. |
| repo-intel index | The persistent per-repo index of symbols, references and facts (endpoints, crons) built from the clone. |
| blast radius | What a PR's changed symbols can affect: callers (direct and indirect), endpoints and crons, from the repo-intel index. |
| degraded | A result built from incomplete data, shown with its reason (for blast radius: `BlastDegradedReason`). |
| smart diff | The PR's files grouped by `SmartDiffRole` (`core`, `tests`, `wiring`, `docs`, `boilerplate`) with finding lines. |
| context document | A git-tracked `.md` file of a repo clone, identified by its repo-relative path. Untrusted data, never rules. |
| context attachment | A stored link from a context document (repo + path) to an agent or a skill; creates no agent or skill version. |
| project context | The context documents included in one run's prompt (direct attachments and those through linked, enabled skills, PR repo only), inside the untrusted block; a document that cannot be used is skipped with a reason. |
| conventions | Repo rules a coding agent should follow: index samples, convention files from the clone, enabled skills. |

## Spec vocabulary

| Term | Meaning |
|---|---|
| untrusted input | Text the product did not write and must treat as data: PR text, diff, repo files, model output, third-party API text, uploads. |
| model call | A request to an LLM provider; specs state when a feature makes none. |
| hermetic test | A test with no real LLM, GitHub or network call. |
