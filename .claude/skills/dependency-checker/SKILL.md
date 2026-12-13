---
name: dependency-checker
description: "Analyses the dependencies of the DevDigest repo (server, client, reviewer-core, mcp, e2e, evals: separate packages linked by tsconfig path aliases, not a monorepo) and produces one fixed-format report: scope, a Mermaid dependency graph, a size table, findings ranked P0/P1/P2/Info with a concrete fix each, and a 3-5 point summary. Covers external npm deps (declared vs installed version, on-disk size, how many files import each one, importance) and internal cross-package links (@devdigest/shared, @devdigest/reviewer-core, relative imports across packages). Finds unused or undeclared deps, version drift across packages, misplaced dev/prod deps and heavy deps with light use. Use whenever someone asks to check, audit, map, chart or clean up dependencies or packages, asks why node_modules is so big, which packages matter most, whether a dep is still used, or wants a dependency diagram, even if they don't say 'dependency-checker'. Read-only: recommends changes, never installs, removes or bumps anything. Not for import direction inside server/ (onion-architecture) or client/ (frontend-ui-architecture), and not for CVE triage beyond flagging that an audit is needed (security)."
metadata:
  version: "1.1.0"
  updated: "2026-12-08"
  scope: repo-wide
  tags: dependencies, npm, pnpm, package-size, version-drift, unused-dependencies, mermaid
---

# Dependency Checker (DevDigest)

Turns the repo's dependency facts into **one report with a fixed shape**, so a developer can scan it in a minute and act on it. The facts come from a script; your job is to verify the candidates, rank them and say exactly what to change.

For a full report, the report is the whole output: its five sections, their order and their tables are a contract that developers and the eval suite (`evals/skills/dependency-checker/`) rely on. A narrow question gets the focused answer instead (below).

**Pick the shape from the question:**
- **Full report** (the template below, all five sections): the user asks to check, audit, analyse, map or clean up the dependencies, wants a report or a diagram, or asks what to fix first. When a request is broad but vague, use this.
- **Focused answer**: the user asks one narrow question about one package or one dependency ("is `moment` still used?", "why is client's node_modules so big?", "which zod does reviewer-core get?"). Answer it in a few lines with the evidence (files, versions, sizes), then a findings table (`# | Finding | Where | Evidence | Fix`, tier in `#`) for only what bears on the question. No graph, no Scope or Size sections unless the question is about size. When the answer is "remove it", name the last check before removal: grep for a dynamic `import()` / `require()` of it and its CLI use in scripts and workflows, then run the package's typecheck and tests. End with one line offering the full report. A question phrased as "quick question", "is X still used?" or "can I drop X?" is always narrow, even when the full script output is attached.

## Repo facts you must get right

- **Not a monorepo.** Each top-level folder with a `package.json` is a standalone package with its own lockfile and `node_modules`. There is no root `package.json` and no `workspace:*` protocol. (`server/pnpm-workspace.yaml` exists only to hold pnpm's `allowBuilds` settings; it declares no workspace.) Never describe packages as linked by workspaces.
- **Package managers:** `server/`, `client/`, `evals/` use **pnpm** (`pnpm-lock.yaml`); `reviewer-core/`, `mcp/`, `e2e/` use **npm** (`package-lock.json`). Every command you suggest uses that package's manager, run inside that folder.
- **Internal code is shared through tsconfig path aliases**, not packages: `@devdigest/shared` (canonical copy `server/src/vendor/shared`, vendored again in `client/src/vendor/shared`), `@devdigest/reviewer-core` (server → `reviewer-core/src`), `@devdigest/ui` (client-local). These are **internal** edges. A relative import that climbs out of one package into another (`../../server/src/...`) bypasses the alias and is a finding.
- **reviewer-core's source runs inside server.** Server executes `reviewer-core/src` through the alias, and those files resolve `openai`/`zod` from `reviewer-core/node_modules`. So reviewer-core's runtime ranges should not have lower floors than server's, and CI must install both.
- **`zod` is part of the shared contract.** Packages that compile `@devdigest/shared` (server, reviewer-core, mcp, client's copy) must agree on its **major** version.

## Workflow

1. **Collect.** From the repo root:
   ```sh
   node .claude/skills/dependency-checker/scripts/collect-deps.mjs --out <scratch-dir>/deps.json > /dev/null
   ```
   `--out` takes any writable path (use the session scratchpad when `/tmp` is sandboxed).
   Limit scope with `--packages server,client` when the user names packages. The JSON has `packages[]` (each dep with `kind`, `range`, `installed`, `sizeKb`, `importance`, `usage`), `internalEdges[]`, `drift[]`, `findings[]` (pre-ranked candidates) and a ready `mermaid` chart. It is offline and read-only (about 1 s). `checks[]` lists what it looked for; `sizeKb` is the package folder, `nativeKb` its platform binaries (`@next/swc-*`, the Claude Agent SDK executable): report both, or the "why is node_modules big" answer is wrong.
   *If the user already pasted the data (package.json contents, sizes, grep results), skip the script and work from what they gave you. Don't ask for tool access.*
2. **Verify every candidate before you report it.** The script is a heuristic: it reads import statements, script bins, config files and string literals. Before calling a dep unused, grep for it once more (dynamic `import()`, CLI use in CI workflows `.github/workflows/*.yml`, `node --import x`, framework plugins loaded by name). If a used dep needs it, check **where** that dep lists it: under `peerDependencies` the package must declare it itself, so keep it (supporting, e.g. `react-dom` for `next`); under plain `dependencies` it is installed anyway, so the direct entry is **redundant-direct** (P2, e.g. `testcontainers` next to `@testcontainers/postgresql`). "Its version satisfies the requirement" is not a reason to keep a redundant entry. For `heavy-light-use`, open the importing file: if it is a re-export barrel (e.g. an icon registry), count the files behind it and usually drop the finding. Also compare runtime **range floors** of linked packages (`reviewer-core` vs `server`): the script compares installed versions only. Drop false positives silently; downgrade anything you could not confirm and say "unconfirmed".
3. **Optional checks that need the network** (`pnpm outdated`, `npm outdated`, `pnpm audit`, `npm audit`): run them only if the user asks or agrees. Otherwise list them under the Summary as a next step.
4. **Write the report** with the template below, filling every section. If a section has nothing in it, keep the heading and write "None found."
5. **Change nothing.** Don't edit `package.json`, lockfiles or code, and don't install, remove or bump anything. Each fix is a recommendation for the developer to confirm ("Remove `moment` from `server/package.json` after confirming…"), never something you report as done.

## Importance (per dependency)

| Level | Rule | Meaning for the developer |
|---|---|---|
| **core** | runtime dep imported by ≥10 production files, or the package's framework (`next`, `fastify`) | Load-bearing: upgrades need a plan and tests |
| **important** | runtime dep imported by 1–9 production files | Real feature dependency: check call sites before changing |
| **supporting** | runtime dep with no direct import but listed as a **peer** of a used dep (e.g. `react-dom` for `next`; a plain `dependencies` entry makes it redundant-direct instead) or referenced by name (e.g. pino transport `'pino-pretty'`) | Keep while its user stays |
| **tooling** | devDependency used by scripts, config or tests | Affects the dev loop and CI, not production |
| **unused?** | no import, script, config, peer or string reference found | Removal candidate after verification |

## Priority tiers (per finding)

| Tier | Use for | Examples |
|---|---|---|
| **P0**: fix now | Can break a build or runtime, or silently couples packages | production code imports a dep the package doesn't declare (works only via hoisting); production code imports another package by relative path instead of its alias or entry point; **major** version mismatch of a dep shared across a package boundary (zod in `@devdigest/shared` consumers) |
| **P1**: fix this sprint | Real debt with a clear fix | unused runtime dependency; devDependency imported by production server code; a test reaching into another package by relative path; major drift between unlinked packages that nothing forces; declared but not installed |
| **P2**: when convenient | Hygiene, cost or size | unused devDependency; direct dep that is only needed transitively (`redundant-direct`); minor/patch drift or lower range floors; prod dep used only by tests; a dep ≥10 MB statically imported by 1–2 files (lazy-load it, use a subpath or a lighter alternative) |
| **Info** | Context, no action required | package not installed so sizes are unknown; client's vendored copy of shared; a different major **required by a peer** of a used dep (evals' `zod` 4 for the Claude Agent SDK); other deliberate choices you verified |

Version drift: report **every** dependency declared in two or more packages with different versions, minor ones included, listing each package's version (`server 3.23.8 · client 3.22.4 · …`). Its tier depends on the rules above; staying silent about drift is never correct.

Every finding names the **package folder, the dependency and a file**. "Consider optimising dependencies" is not a finding.

## Report template (use exactly)

````markdown
# Dependency report: <scope, e.g. "all packages" or "server, client"> · <YYYY-MM-DD>

## 1. Scope
| Package | Manager | Lockfile | Prod deps | Dev deps | node_modules | Notes |
|---|---|---|---|---|---|---|
| server | pnpm | pnpm-lock.yaml | 23 | 8 | 270 MB | |
<one line: what was analysed (sources scanned, data source: script or user-supplied) and what was NOT (network checks skipped, packages not installed)>

## 2. Dependency Graph
```mermaid
flowchart LR
  <internal packages as boxes; tsconfig-alias edges as thick arrows labelled with the alias;
   relative cross-package imports as dotted arrows labelled "relative ⚠";
   then each package → its top external runtime deps, coloured by importance>
```
Legend: thick arrow = path alias (internal) · dotted ⚠ = relative import across packages · red = core · amber = important · green = supporting · grey = tooling · dashed = unused?

**Internal links** (path aliases / relative imports between our packages): <list each edge: from → to via alias or relative path, with a file>
**External deps** (npm packages): <count per package; details in section 3>

## 3. Size Breakdown
| Package | Dependency | Kind | Version | Size | Importance | Used in |
|---|---|---|---|---|---|---|
| client | next | prod | 15.x | 154 MB (+125 MB native) | core | 40 files |
<per package: its runtime deps largest first, **at most 8 rows**, then one row "+N more · X MB total" for the rest; then up to 3 devDeps ≥ 5 MB; sizes in MB with one decimal under 10 MB; add "(+N MB native)" from nativeKb. A dep named in a finding always gets a row, even past the cap>
**Heaviest:** <top 3 across the repo with one line each on why they are that big / whether that is expected>

## 4. Findings & Priorities
### P0: fix now
| # | Finding | Where | Evidence | Fix |
|---|---|---|---|---|
| P0-1 | <what is wrong, one line> | `<package>/package.json` · `<file>` | <file:line, versions, counts> | <exact change + command in that package's manager> |
### P1: fix this sprint
<same table>
### P2: when convenient
<same table>
### Info
<bullets>

## 5. Summary
1. <most important action, naming package + dependency>
2. …
<3 to 5 items ordered by priority. End with the next check to run (e.g. "`pnpm audit` in server/ — skipped, needs network").>
````

### Mermaid rules

- Start from the script's `mermaid` field. Keep it to about 30 nodes: internal packages + up to 6 runtime deps per package. Drop tooling unless the user asked about dev deps.
- Node IDs are ASCII (`pkg_server`, `dep_zod`). Put labels with `@`, `/` or `.` in quotes.
- When packages use different majors of one dep, draw one node per major (`zod 3`, `zod 4`); the script already does.
- Never draw a `workspace:*` edge: none exist.

## Suggestions playbook

| Situation | Recommend |
|---|---|
| Redundant direct dep | remove it; the dep that needs it keeps installing it |
| Unused runtime dep | `pnpm remove <dep>` / `npm uninstall <dep>` in that folder, after a final grep and `typecheck` + tests |
| Prod dep used only by tests | move to devDependencies (`pnpm add -D` / `npm i -D`) |
| Undeclared import | declare it in that package with its own manager; never rely on hoisting |
| Relative import across packages | use the existing alias (`@devdigest/shared`, `@devdigest/reviewer-core`) or expose the symbol through the target's entry point; for test helpers, copy a small fake locally |
| Major drift of a shared-contract dep | align on one major across the linked packages, upgrading in one PR with typecheck in every consumer |
| Heavy dep, 1–2 call sites | dynamic `import()` / `next/dynamic` at the call site, a subpath import, or a lighter library; quantify the size |
| Duplicate libraries for one job | pick one, name the files to migrate |

## Checklist before you answer

- [ ] Right shape: full report (five sections, in order, exact headings) unless the question is narrow
- [ ] Size table capped at 8 runtime rows per package plus a "+N more" row
- [ ] Graph is valid Mermaid (`flowchart`), shows internal alias edges separately from npm deps
- [ ] Size table has real numbers (or "n/a: not installed" with the reason)
- [ ] Every finding has a tier, a package, a dependency or file, evidence and a concrete fix
- [ ] Each relative cross-package import is its own finding: production code → P0, test code → P1; never merged into one row
- [ ] When `@devdigest/shared` is in scope, Info notes client's vendored copy (`client/src/vendor/shared`) as deliberate, not a defect
- [ ] Commands use the package's own manager (pnpm vs npm)
- [ ] No claim of workspaces; nothing reported as already changed
- [ ] Summary has 3–5 prioritised actions
