# Spec: Onboarding Generator (client)
Spec ID: SPEC-16
Status: implemented
Supersedes: —
Milestone: M5 · Related: SPEC-15 ([specs/server/M5-onboarding-generator.md](../server/M5-onboarding-generator.md)), SPEC-14 ([specs/client/M5-project-context.md](M5-project-context.md)), SPEC-12 ([specs/client/M4-blast-radius.md](M4-blast-radius.md)) · Design: `screen_tour_context.jsx` (artboards "Onboarding Tour (N5)", "Onboarding Tour · empty"), `chrome.jsx` (nav)
Revision: R2 · 2026-12-06 · code review CR-21: unreadable index snapshot gets its own skeleton/failure reason with a Retry action, not index_failed → Resync

## Problem and user
A developer who is new to a codebase connected to DevDigest has no page that walks
them through it. The design shows an Onboarding Tour page with five collapsible
sections, an "On this page" list and Regenerate / Share link buttons, but only in an
ideal and an empty state. The studio has no nav item for it, the existing
`onboarding` texts describe five other sections, and the active-nav rule already
lights "Onboarding Tour" on the add-repo page (`/onboarding`). The design's header
promises "index of 12,450 files · last refreshed 2h ago", which the data cannot say
honestly, and its Share link points at a local server nobody else can open.

With this feature the developer opens the Onboarding Tour page of a repo from the
nav, generates the tour once, and reads Architecture overview, Critical paths, How to
run locally, Guided reading path and First tasks. The page states honestly what the
tour is based on (full, partial or skeleton, with the reason and one recovery
action), whether it is out of date, and what the generation cost. The developer can
copy each command and the whole tour as Markdown.

```mermaid
flowchart LR
  nav[Nav: Onboarding Tour] --> repo{Repo selected?}
  repo -- no --> pick[Choose a repo]
  repo -- yes --> has{Tour stored?}
  has -- no --> empty[Empty state + Generate]
  empty --> gen[Generating]
  has -- yes --> tour[Tour: 5 sections]
  gen --> tour
  tour --> regen[Regenerate]
  regen --> gen
  tour --> copy[Copy command / Copy as Markdown]
  tour --> open[Open file on GitHub]
```

### Clarifications
The six clarification categories of the analysis, as they reach the page:

| Category | Decision (analysis ref.) | Where in this spec |
|---|---|---|
| K-1 What "onboarding" means in DevDigest | A per-repo tour with five fixed sections; the add-repo wizard stays separate and no longer lights the tour nav item; up to 3 first tasks with difficulty as text (Q-1, Q-11, Q-13) | AC-1, AC-4, AC-6, AC-36, AC-49 |
| K-2 A very large repo | Header shows "<indexed> of <total> source files"; bounded coverage is a `partial` badge with its reason; truncated facts are said (Q-4, P-1) | AC-27, AC-22, AC-23, AC-31 |
| K-3 What to show without a full clone or with a degraded index | Skeleton and partial tours show a badge, the reason and one recovery action; the empty state warns before generating (Q-5, P-15, P-19) | AC-12, AC-22, AC-23, AC-24, AC-51, AC-63 |
| K-4 Fact sources, determinism, ranking, grounding | The page keeps the API order; "Ranked by import graph only"; the diagram comes from the API, with a text alternative (Q-3, Q-9, Q-10) | AC-38, AC-39, AC-40, AC-46, AC-47 |
| K-5 Tour lifecycle | Stored tour, background generation with polling that survives reload, stale banner, a failed Regenerate keeps the tour; "Copy as Markdown" replaces Share link; route `/repos/:repoId/tour`, shortcut `g o` (Q-6, Q-8, Q-13) | AC-2, AC-13 … AC-21, AC-33 … AC-35 |
| K-6 Cost, reliability, observability | Header shows "1 model call · $cost · model", "0 model calls" or "cost unknown"; the empty state names the one model call (Q-7, Q-14, P-3) | AC-11, AC-28, AC-29, AC-30 |

## Goals / Non-goals
**Goals**
- G-1 Reach the Onboarding Tour page of the active repo from the nav or a shortcut, without the add-repo page lighting the same item.
- G-2 Generate and regenerate the tour in the background, and show every state of the page honestly: no repo, loading, load error, empty, generating, failed, stale, full, partial, skeleton.
- G-3 Show the five sections with their facts: narrative and diagram, critical paths, copyable run commands, the ranked reading path and first tasks.
- G-4 Show what the tour is based on and what it cost: file coverage, index SHA, model calls, cost and model.
- G-5 Let the developer take the tour away as Markdown and open each file on GitHub.
- G-6 Make the page usable by keyboard and screen reader and fully translatable.

**Non-goals**
- NG-1 Share link: DevDigest is local-first, so a link to the page cannot be opened by a colleague; "Copy as Markdown" replaces it.
- NG-2 An in-app code viewer; "Open" goes to the file on GitHub.
- NG-3 Editing the tour, tour history or comparing tours.
- NG-4 Changes to the add-repo wizard beyond the nav active-item fix.
- NG-5 Remembering which sections were collapsed.
- NG-6 Running commands from the page.

## User stories
- US-1 As a developer new to a codebase, I want an Onboarding Tour item in the nav, so that I find the tour of the active repo in one click or shortcut. (G-1 → AC-1, AC-2, AC-3, AC-4, AC-5)
- US-2 As a developer new to a codebase, I want to generate the tour and keep working while it is written, so that I do not wait on a spinner. (G-2 → AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-58, AC-63)
- US-3 As a developer new to a codebase, I want the page to say when loading or generation failed, so that I can retry without losing the tour I had. (G-2 → AC-7, AC-8, AC-9, AC-19, AC-20, AC-64)
- US-4 As a developer new to a codebase, I want to see when the tour is out of date or incomplete and what to do about it, so that I trust what I read. (G-2 → AC-21, AC-22, AC-23, AC-24, AC-25, AC-51)
- US-5 As a developer new to a codebase, I want the architecture narrative, a diagram, the critical paths and copyable run commands, so that I can understand and start the project. (G-3 → AC-36, AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45)
- US-6 As a developer new to a codebase, I want an ordered reading path and a few first tasks, so that I know what to read first and where to contribute. (G-3 → AC-46, AC-47, AC-48, AC-49, AC-50, AC-51, AC-52)
- US-7 As a workspace user running a demo, I want the header to show coverage, index SHA, model calls and cost, so that I can show what the tour is based on and what it cost. (G-4 → AC-26, AC-27, AC-28, AC-29, AC-30, AC-31)
- US-8 As a developer new to a codebase, I want to copy the whole tour as Markdown and open each file on GitHub, so that I can share it in chat or a README and read the code. (G-5 → AC-32, AC-33, AC-34, AC-42, AC-48)
- US-9 As a keyboard or screen reader user, I want to move between sections, collapse them and copy commands with the keyboard, so that the page works without a mouse. (G-6 → AC-53, AC-54, AC-55, AC-56, AC-57, AC-59, AC-60, AC-61, AC-62)

## Acceptance criteria (EARS)
States of the Onboarding Tour page:

```mermaid
stateDiagram-v2
  [*] --> NoRepo : no repo selected
  [*] --> Loading : repo selected
  Loading --> LoadError : request failed
  LoadError --> Loading : Retry
  Loading --> NotFound : 404
  Loading --> Empty : tour null, idle
  Loading --> Generating : generation in progress
  Loading --> Shown : tour stored
  Empty --> Generating : Generate (202)
  Shown --> Generating : Regenerate (202)
  Generating --> Shown : new tour stored
  Generating --> Shown : failed, previous tour kept (banner)
  Generating --> Empty : failed, no tour (banner)
  state Shown {
    [*] --> Full
    [*] --> Partial
    [*] --> Skeleton
  }
```

`Shown` also carries the Out-of-date banner whenever the API returns `stale: true`.

### P1 — Navigation
- [x] AC-1 The app shell shall show an "Onboarding Tour" item in the WORKSPACE nav group, between "Pull Requests" and "Project Context", that links to the Onboarding Tour page of the active repo. (verify: unit)
- [x] AC-2 WHEN the user presses `g` then `o`, the app shell shall open the Onboarding Tour page of the active repo. (verify: unit)
- [x] AC-3 WHILE the Onboarding Tour page is open, the app shell shall mark the "Onboarding Tour" item as active. (verify: unit)
- [x] AC-4 WHILE the add-repo page `/onboarding` is open, the app shell shall not mark the "Onboarding Tour" item as active. (verify: unit)
- [x] AC-5 WHILE no repo is selected, the Onboarding Tour page shall show a prompt to choose a repo instead of the tour. (verify: unit)
- [x] AC-6 The Onboarding Tour page shall live at `/repos/:repoId/tour`. (verify: unit, e2e)

### P1 — Page states and generation
- [x] AC-7 WHILE the tour is loading, the Onboarding Tour page shall show placeholder cards for the five sections. (verify: unit)
- [x] AC-8 IF loading the tour fails, THEN the Onboarding Tour page shall show "Couldn’t load the onboarding tour" with a Retry button. (verify: unit)
- [x] AC-9 IF the API returns 404 for the repo, THEN the Onboarding Tour page shall show "Repo not found" with a link to the repo list. (verify: unit)
- [x] AC-10 WHILE no tour is stored and no generation is in progress, the Onboarding Tour page shall show an empty state with a "Generate onboarding tour" button. (verify: unit)
- [x] AC-11 WHILE the empty state is shown, the Onboarding Tour page shall show "Uses one model call (<model>)" with the `onboarding` feature model from the workspace settings. (verify: unit)
- [x] AC-12 WHILE the empty state is shown and the repo's repo-intel index is missing or not `full` for a reason other than index reason `no_files`, the Onboarding Tour page shall show a warning that names the index status next to a Resync button. (verify: unit)
- [x] AC-13 WHEN the user activates Generate or Regenerate, the Onboarding Tour page shall call `POST /repos/:id/onboarding` and show the generating state. (verify: unit)
- [x] AC-14 WHILE a generation is in progress, the Onboarding Tour page shall disable the Generate and Regenerate buttons. (verify: unit)
- [x] AC-15 WHILE a generation is in progress, the Onboarding Tour page shall show "Generating the onboarding tour…" above the previously stored tour, if one exists. (verify: unit)
- [x] AC-16 WHEN a generation finishes, the Onboarding Tour page shall show the result within 5 s without a page reload. (verify: unit, e2e)
- [x] AC-17 WHEN the user reloads or reopens the page during a generation, the Onboarding Tour page shall show the generating state. (verify: unit)
- [x] AC-18 WHILE no generation is in progress, the Onboarding Tour page shall not poll the API. (verify: unit)
- [x] AC-19 IF a generation ends in state `failed` while a tour is stored, THEN the Onboarding Tour page shall keep that tour and show a banner with the failure reason and a Retry button. (verify: unit)
- [x] AC-20 IF a generation ends in state `failed` while no tour is stored, THEN the Onboarding Tour page shall show the empty state with a banner that names the failure reason. (verify: unit)
- [x] AC-21 WHILE the API returns `stale: true`, the Onboarding Tour page shall show an Out-of-date banner ("Out of date: index moved to <sha7>" or "Out of date: the tour generator changed") with a Regenerate button. (verify: unit)

### P1 — Status, coverage and cost
- [x] AC-22 The Onboarding Tour page shall show a status badge with the text "Full", "Partial" or "Skeleton" and, for each reason, its text from the Reference table "Reasons". (verify: unit)
- [x] AC-23 WHILE the tour is partial or skeleton, the Onboarding Tour page shall show at most one recovery action: the action of the first reason in the Reference table "Reasons" that has one. (verify: unit)
- [x] AC-24 WHEN the user activates Resync, the Onboarding Tour page shall call the existing Resync route of the repo and show "Resync started". (verify: unit)
- [x] AC-25 WHEN the user activates "Add a key in Settings → API Keys", the app shall open the API Keys settings page. (verify: unit)
- [x] AC-26 The Onboarding Tour page header shall show "Onboarding for <repo full name>". (verify: unit)
- [x] AC-27 The Onboarding Tour page header shall show "Generated <relative time> · <indexed> of <total> source files · index at <sha7>". (verify: unit)
- [x] AC-28 WHEN the tour metadata has `llm_calls: 1` and a cost, the header shall show "1 model call · $<cost> · <model>". (verify: unit)
- [x] AC-29 WHEN the tour metadata has `llm_calls: 0`, the header shall show "0 model calls". (verify: unit)
- [x] AC-30 IF the tour metadata has `llm_calls: 1` and `cost_usd: null`, THEN the header shall show "1 model call · cost unknown · <model>". (verify: unit)
- [x] AC-31 WHILE the tour metadata has `truncated: true`, the Onboarding Tour page shall show "Some facts were left out to fit the prompt budget" in the header. (verify: unit)

### P1 — Copy as Markdown
- [x] AC-32 WHEN the user activates "Copy as Markdown", the Onboarding Tour page shall write the whole tour to the clipboard in the format of the Reference table "Markdown export". (verify: unit)
- [x] AC-33 WHEN a copy to the clipboard succeeds, the activated copy button shall show "Copied" for 2 s. (verify: unit)
- [x] AC-34 IF a copy to the clipboard fails, THEN the Onboarding Tour page shall show "Couldn’t copy". (verify: unit)
- [x] AC-35 The Onboarding Tour page shall not show a Share link action. (verify: unit)

### P1 — Sections
- [x] AC-36 The Onboarding Tour page shall show the five sections in the API order under the headings "Architecture overview", "Critical paths", "How to run locally", "Guided reading path" and "First tasks". (verify: unit)
- [x] AC-37 The Architecture overview card shall render the narrative as Markdown with raw HTML disabled. (verify: unit)
- [x] AC-38 The Architecture overview card shall render the diagram from the API's Mermaid text in strict mode, which allows no scripts and no click handlers. (verify: unit)
- [x] AC-39 The Architecture overview card shall show a text list of the diagram's components and connections. (verify: unit)
- [x] AC-40 IF the diagram cannot be rendered, THEN the Architecture overview card shall show only the text list of components and connections. (verify: unit)
- [x] AC-41 The Critical paths card shall show each file with its path, its factual reason and, when present, its model line. (verify: unit)
- [x] AC-42 WHEN the user activates "Open" on a critical path, the Onboarding Tour page shall open that file on GitHub at the tour's `indexed_sha` in a new tab. (verify: unit)
- [x] AC-43 The How to run locally card shall show the steps as a numbered list with each command verbatim in monospace. (verify: unit)
- [x] AC-44 WHEN the user activates the copy button of a step, the How to run locally card shall write that command text to the clipboard. (verify: unit)
- [x] AC-45 IF the how to run section has no steps, THEN the How to run locally card shall show "No run commands detected". (verify: unit)
- [x] AC-46 The Guided reading path card shall show the files in the API order, numbered from 1, each with its "why" line or, when absent, its factual reason. (verify: unit)
- [x] AC-47 WHILE the tour metadata has `rank_signal: import_graph`, the Guided reading path card shall show "Ranked by import graph only". (verify: unit)
- [x] AC-48 WHEN the user activates a reading path file, the Onboarding Tour page shall open that file on GitHub at the tour's `indexed_sha` in a new tab. (verify: unit)
- [x] AC-49 The First tasks card shall show each task with its title, scope, description and difficulty as the text "Low", "Medium" or "High". (verify: unit)
- [x] AC-50 IF the tour is full or partial and has no first tasks, THEN the First tasks card shall show "No first tasks suggested". (verify: unit)
- [x] AC-51 WHILE the tour is a skeleton, the First tasks card shall show "First tasks need a model call". (verify: unit)
- [x] AC-52 WHEN a file path is wider than its column, the Onboarding Tour page shall shorten it in the middle and expose the full path as its tooltip and accessible name. (verify: unit)

### P1 — Navigation within the page and accessibility
- [x] AC-53 The Onboarding Tour page shall show an "On this page" navigation landmark with one link per section. (verify: unit)
- [x] AC-54 WHILE a section is in view, the "On this page" list shall mark its link with `aria-current`. (verify: unit)
- [x] AC-55 WHEN the user activates an "On this page" link, the Onboarding Tour page shall scroll to that section and move focus to its heading. (verify: unit)
- [x] AC-56 The Onboarding Tour page shall render each section heading as a button with `aria-expanded`, and all sections expanded on page load. (verify: unit)
- [x] AC-57 WHEN the user activates a section heading button, the Onboarding Tour page shall collapse or expand that section. (verify: unit)
- [ ] AC-58 WHEN a user activates Generate or Regenerate on the hermetic stack for the seeded repo, which has no repo-intel index, the Onboarding Tour page shall show the skeleton tour with its five sections, the "Skeleton" status badge and "0 model calls". (verify: e2e)
- [x] AC-59 The Onboarding Tour page shall give each command copy button the accessible name "Copy command <N>". (verify: unit)
- [ ] AC-60 The Onboarding Tour page shall convey status, reasons and difficulty in text, never by color alone. (verify: unit, manual)
- [x] AC-61 The Onboarding Tour page shall take every visible string from the `onboarding` and `shell` message namespaces, with the previous texts about other sections removed. (verify: unit)
- [x] AC-62 The Onboarding Tour page shall format relative time, file counts, cost and the plural of "model call" through the locale formatters. (verify: unit)

### P1 — Empty state for repos without JavaScript or TypeScript
- [x] AC-63 WHILE the empty state is shown and the repo's repo-intel index is `partial` only because of index reason `no_files`, the Onboarding Tour page shall show, without a Resync button, a warning that the repo's language is unsupported and the tour will be `partial` or `skeleton` with reason `unsupported_language`. (verify: unit)

### P1 — Unreadable index during a generation
- [x] AC-64 IF a generation ends in state `failed` with reason `index_unreadable`, THEN the Onboarding Tour page shall show the failure banner with the reason text of the Reference table "Reasons" and a Retry button, without a Resync button. (verify: unit)

### Reference
**Reasons** (from SPEC-15; table order decides which recovery action is shown):

| Reason | Text | Recovery action |
|---|---|---|
| `no_api_key` | No API key for <provider>. | "Add a key in Settings → API Keys" |
| `no_index` | This repo has no index yet. | Resync |
| `index_failed` | The repo index failed or is degraded. | Resync |
| `index_partial` | The repo index is partial. | Resync |
| `repo_facts_missing` | The index predates run-command detection. | Resync |
| `model_failed` | The model call failed. | Retry (Regenerate) |
| `model_output_invalid` | The model returned an invalid tour. | Retry (Regenerate) |
| `generation_timeout` | Generation took longer than 120 s. | Retry (Regenerate) |
| `index_unreadable` | Couldn’t read the repo index. Try again. | Retry (Regenerate) |
| `flag_off` | Repo intelligence is turned off on this server. | — |
| `index_bounded` | Based on <N> of <M> source files. | — |
| `unsupported_language` | No JavaScript or TypeScript files were indexed. | — |

`generation_timeout` and `index_unreadable` are generation-level reasons (SPEC-15, "Generation-level
reasons"): they appear only in the failure banner of a generation, never on a tour badge, and
their action is always Retry. `index_failed` (index status `failed` or `degraded`) keeps
Resync; `index_unreadable` (the index could not be read, for example after a brief database
error) never offers Resync.

**Markdown export** (Copy as Markdown):

| Part | Format |
|---|---|
| Title | `# Onboarding for <repo>` and a line with status, coverage and `index at <sha7>` |
| Sections | `## <heading>` for each of the five sections, in the page order |
| Architecture | Narrative, then the diagram in a `mermaid` code block, then the components list |
| Critical paths, Guided reading path | Numbered list: `` `<path>` — <line or reason> `` |
| How to run locally | Numbered list, each command in a `sh` code block |
| First tasks | List: `**<title>** (<difficulty>) — <scope>: <description>` |

## Edge cases
- EC-1 Add-repo page `/onboarding` open → the Onboarding Tour item is not active (→ AC-4).
- EC-2 No repo selected → prompt to choose a repo (→ AC-5).
- EC-3 Repo of another workspace or deleted → "Repo not found" (→ AC-9).
- EC-4 Index missing or partial before the first generation → the warning with Resync appears next to Generate (→ AC-12).
- EC-19 Python or Go repo (index `partial` only with index reason `no_files`) before the first generation → an "unsupported language" warning next to Generate, no Resync (→ AC-63).
- EC-5 User leaves the page during a generation and comes back → still generating, then the tour appears (→ AC-17, AC-16).
- EC-6 Generate clicked twice, or in two tabs → one generation; buttons stay disabled until it ends (→ AC-14, SPEC-15 AC-16).
- EC-7 Regenerate fails while a tour is shown → the tour stays with a failure banner and Retry (→ AC-19).
- EC-8 First generation fails → empty state with the reason (→ AC-20).
- EC-20 Generation fails because the index could not be read (`index_unreadable`), with or without a stored tour → banner "Couldn’t read the repo index. Try again." with Retry and no Resync; a stored tour stays (→ AC-64, AC-19, AC-20).
- EC-9 Index moved after generation → Out-of-date banner (→ AC-21).
- EC-10 Several reasons at once (for example `index_bounded` and `no_api_key`) → every reason text shown, one action (→ AC-22, AC-23).
- EC-11 Price unknown → "cost unknown" (→ AC-30).
- EC-12 Diagram text fails to render → text list only (→ AC-40).
- EC-13 No run commands → "No run commands detected" (→ AC-45).
- EC-14 Skeleton tour → First tasks says a model call is needed (→ AC-51).
- EC-15 Very long paths → shortened in the middle, full path in tooltip (→ AC-52).
- EC-16 Clipboard blocked by the browser → "Couldn’t copy" (→ AC-34).
- EC-17 Narrative holds HTML or a script tag → rendered as text, not HTML (→ AC-37).
- EC-18 Stored tour in an old format → the API returns `tour: null`, so the empty state shows (→ AC-10).

## Non-functional requirements
- NFR-1 performance — with a stored tour the page shows the tour within 1 s of navigation on a local server, and polling during a generation sends at most one `GET` per 2 s (AC-16, AC-18) (verify: unit, manual)
- NFR-2 cost — opening, reloading or polling the page never starts a generation; only Generate, Regenerate and Retry call `POST /repos/:id/onboarding` (AC-13) (verify: unit)
- NFR-3 security — the narrative renders without raw HTML, the diagram renders in strict mode, and links lead only to GitHub file URLs built from the repo and tour paths (AC-37, AC-38, AC-42, AC-48) (verify: unit)
- NFR-4 compatibility — the page reads the `Onboarding` contract from the client copy of `@devdigest/shared`, identical to the server copy; the add-repo wizard behaves as before apart from the nav fix (AC-4) (verify: contract, unit)
- NFR-5 observability — n/a: the client logs nothing; model calls and cost come from the server metadata and log (SPEC-15 AC-74) and are shown in the header (AC-28)
- NFR-6 testing — unit tests mock the API; the e2e path "Generate → skeleton tour" runs on the hermetic stack for the seeded repo without a repo-intel index, so it makes 0 model calls and no real LLM or GitHub call (AC-58); the path with 1 model call is covered by the server integration tests (SPEC-15 NFR-8) and the page unit tests, not by e2e. This flow is the one allowed exception to the e2e rule "flows target read-only seeded data": it writes only to the ephemeral hermetic database, and it is idempotent on rerun — it starts with Generate when no tour is stored and Regenerate when a skeleton tour from an earlier run is stored, and ends in the same skeleton state (verify: e2e)
- NFR-7 a11y — WCAG 2.2 AA: every action reachable by keyboard with a visible focus, section headings as buttons with `aria-expanded`, named copy buttons, `aria-current` in "On this page", a text alternative for the diagram, and no meaning carried by color alone (AC-39, AC-53 … AC-60) (verify: unit, manual)
- NFR-8 i18n — every string, including reason texts and the "model call" plural, lives in the `onboarding` and `shell` namespaces; dates, numbers and cost use the locale formatters (AC-61, AC-62) (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Tour, stale flag, generation state | server · `GET /repos/:id/onboarding` (`Onboarding`, SPEC-15) | DevDigest DB | read on open and polled only while generating; no model call |
| Start a generation | server · `POST /repos/:id/onboarding` → 202 | server | one generation per repo; one model call at most |
| Index status and index reason (`no_files`) for the empty-state warning | server · `GET /repos/:id/index-state` | repo-intel index | existing route; AC-12, AC-63 need the index reason `no_files` (see Q-4) |
| Resync | server · `POST /repos/:id/resync` → 202 | repo-intel | existing route |
| `onboarding` feature model name | server · Feature Models settings | DevDigest DB | shown in the empty state |
| Repo full name | server · repo contract (`full_name`) | DevDigest DB | header and GitHub links |

Communication for one generation:

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant P as Onboarding Tour page
  participant API as API
  U->>P: open /repos/:repoId/tour
  P->>API: GET /repos/:id/onboarding
  API-->>P: tour or null, stale, generation state
  U->>P: Generate or Regenerate
  P->>API: POST /repos/:id/onboarding
  API-->>P: 202 generating
  loop every 2 s while generating
    P->>API: GET /repos/:id/onboarding
    API-->>P: generation state
  end
  alt new tour stored
    P->>U: tour with status badge and cost
  else failed
    P->>U: previous tour or empty state + reason banner + Retry
  end
```

Boundary contracts: the page uses only the two onboarding routes of SPEC-15 and the
existing index state and Resync routes; it adds no route. GitHub file links have the
form `https://github.com/<full_name>/blob/<indexed_sha>/<path>`.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Narrative and model lines | Model output | Markdown with raw HTML disabled; plain text elsewhere | AC-37, AC-41, AC-46 |
| Mermaid diagram text | Built from repo directory and service names | Strict rendering mode, text alternative, fallback on failure | AC-38, AC-39, AC-40 |
| Paths, commands, scripts | Repo files | Shown as text, verbatim, never executed; links only to GitHub file URLs | AC-42, AC-43, AC-48 |
| Clipboard content | Built from the untrusted fields above | Plain Markdown text, written only on a user action | AC-32, AC-44 |

## Open questions
- Q-1 The 2 s "Copied" duration and the 2 s polling interval were set by the spec-creator — non-blocking — user — keep unless the existing pages use other values; align with the Blast radius Resync polling.
- Q-2 Should the empty-state warning also block Generate when the result can only be a skeleton? — non-blocking — user — no: the skeleton tour is still useful and costs 0 model calls.
- Q-3 Exact message keys and the replacement of the old `onboarding` texts — non-blocking — для planner — keep the texts of this spec and the Reference table "Reasons".
- Q-4 Whether `GET /repos/:id/index-state` already returns the index reason `no_files` to the page (the indexer records it, the route's degraded reasons do not list it) — non-blocking — для planner — if not, expose it through the existing index state contract in both copies of `@devdigest/shared`, or carry it in the `Onboarding` response; the meaning of AC-12 and AC-63 stays the same.
