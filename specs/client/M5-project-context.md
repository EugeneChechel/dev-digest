# Spec: Project Context (client)
Spec ID: SPEC-14
Status: approved
Supersedes: —
Milestone: M5 · Related: SPEC-13 ([specs/server/M5-project-context.md](../server/M5-project-context.md)) · Design: `screen_tour_context.jsx` (artboards "Project Context (N6)", "Project Context · empty"), `screen_trace.jsx` ("Run Trace · completed", "Run Trace · prompt-block search modal"), `chrome.jsx` (nav)

## Problem and user
A workspace user wants review agents to know the project's PRDs, specs and ADRs,
which already live as Markdown in the repo. The studio has no page for them: the
nav has no Project Context item, and the trace's "Specs read" row is always empty.
The design shows a Project Context page with a file list and a preview, but it
also shows editing, uploads and a coverage ring that the product cannot back, and
it has no way to attach a document to an agent or a skill.

With this feature the workspace user opens the Project Context page of a repo,
browses its Markdown files, reads one in a read-only preview with its token cost,
and attaches it to agents or skills from two tabs. After a run, the reviewer sees
in the trace which documents were sent, how many tokens each cost, which were
skipped and why, and can read the full text that went to the model.

```mermaid
flowchart LR
  nav[Nav: Project Context] --> page{Repo selected?}
  page -- no --> pick[Choose a repo]
  page -- yes --> list[Markdown tree + filter]
  list --> doc[Select a document]
  doc --> preview[Read-only preview, tokens, used by N agents]
  preview --> tabs[Agents tab / Skills tab]
  tabs --> toggle[Toggle attach switch]
  toggle --> run[Next run of a PR in this repo]
  run --> trace[Trace: Specs read + Project context block]
```

## Goals / Non-goals
**Goals**
- G-1 Reach a repo's Project Context page from the nav and browse its Markdown documents in every state (no repo, no clone, empty, loading, error, truncated).
- G-2 Read one document in a read-only preview with its size, token cost per prompt and the number of agents that use it.
- G-3 Attach and detach a document to agents and skills from Agents and Skills tabs, including detaching documents that no longer exist.
- G-4 Show in the run trace which documents were sent, their tokens, which were skipped with the reason, and the full text sent.

**Non-goals**
- NG-1 Edit mode, New file, New folder and Upload: the clone is read-only (see SPEC-13 NG-1).
- NG-2 The COVERAGE ring and chunk / embedding statistics.
- NG-3 Attaching documents from the Agent editor or the Skill editor; attach happens only on the Project Context page in M5.
- NG-4 A Re-index button or syncing the clone from this page; upstream changes come from the existing repo Refresh and Resync.
- NG-5 A per-document text view in the trace; the full text is read in the existing "Project context (dynamic)" prompt block.

## User stories
- US-1 As a workspace user, I want a Project Context item in the nav, so that I can find the repo's documents in one click or shortcut. (G-1 → AC-1, AC-2, AC-3)
- US-2 As a workspace user, I want the page to tell me honestly when there is nothing to show or something failed, so that I know what to do next. (G-1 → AC-4, AC-5, AC-6, AC-7, AC-8, AC-9)
- US-3 As a workspace user, I want a filterable folder tree of the repo's Markdown files with sizes, so that I find a document in a large repo. (G-1 → AC-10, AC-11, AC-12, AC-13, AC-16)
- US-4 As a workspace user, I want to read a document with its token cost and usage, so that I know what attaching it will add to each prompt. (G-2 → AC-17, AC-18, AC-19, AC-20, AC-21, AC-22)
- US-5 As a workspace user, I want to toggle a document per agent and per skill, so that the right agents get the right context. (G-3 → AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-33)
- US-6 As a workspace user, I want to see the real cost per agent, including indirect attachments and per-file repetition, so that I avoid expensive surprises. (G-3 → AC-29, AC-30, AC-31, AC-32)
- US-7 As a workspace user, I want to detach documents that were deleted from the repo, so that they stop showing up as skipped. (G-3 → AC-14, AC-15)
- US-8 As a reviewer, I want the trace to list the documents sent and skipped and to show the full text sent, so that I can audit what the agent saw. (G-4 → AC-34, AC-35, AC-36, AC-37)

## Acceptance criteria (EARS)
States of the Project Context page:

```mermaid
stateDiagram-v2
  [*] --> NoRepo : no repo selected
  [*] --> Loading : repo selected
  Loading --> LoadError : request failed
  LoadError --> Loading : Retry
  Loading --> NoClone : clone_available false
  Loading --> Empty : 0 Markdown files
  Loading --> Ready : files listed
  Ready --> Loading : Refresh
  Ready --> DocShown : select a file
  DocShown --> DocGone : 404
  DocShown --> DocTooLarge : context_doc_too_large
  DocShown --> DocUnreadable : context_doc_unreadable
```

### P1 — Navigation and page states
- [ ] AC-1 The app shell shall show a "Project Context" item in the WORKSPACE nav group that links to the Project Context page of the active repo. (verify: unit)
- [ ] AC-2 WHEN the user presses `g` then `c`, the app shell shall open the Project Context page of the active repo. (verify: unit)
- [ ] AC-3 WHILE no repo is selected, the Project Context page shall show a prompt to choose a repo instead of the file list. (verify: unit)
- [ ] AC-4 WHILE the listing is loading, the Project Context page shall show a skeleton of the file list. (verify: unit)
- [ ] AC-5 IF the listing fails to load, THEN the Project Context page shall show the message "Couldn’t load project context" with a Retry button. (verify: unit)
- [ ] AC-6 WHEN the user clicks Retry, the Project Context page shall request the listing again. (verify: unit)
- [ ] AC-7 WHILE the listing reports `clone_available: false`, the Project Context page shall show "Clone not available" with a hint to run the repo Refresh or Resync. (verify: unit)
- [ ] AC-8 WHILE the clone has 0 Markdown files, the Project Context page shall show "No Markdown files in this repo" with the hint "Commit docs to the default branch, then Refresh". (verify: unit)
- [ ] AC-9 WHILE the listing reports `truncated: true`, the Project Context page shall show "Showing the first 2,000 Markdown files" above the tree. (verify: unit)

### P1 — File list
- [ ] AC-10 The Project Context page shall show the Markdown files as a folder tree with each file's name and size in KB. (verify: unit)
- [ ] AC-11 WHEN the user types in the filter field, the tree shall show only files whose path contains the typed text, case-insensitive. (verify: unit)
- [ ] AC-12 WHEN a path does not fit its row, the tree shall cut it with an ellipsis and show the full path in a tooltip. (verify: unit)
- [ ] AC-13 WHEN the user clicks Refresh, the Project Context page shall request the listing again without starting a clone sync. (verify: unit)
- [ ] AC-14 WHILE the listing has missing entries, the Project Context page shall show a "Missing (n)" group with each path, its agents and skills, and a Detach button. (verify: unit)
- [ ] AC-15 WHEN the user clicks Detach on a missing entry, the Project Context page shall remove every attachment of that path and drop the entry from the group. (verify: unit)
- [ ] AC-16 The Project Context page shall show the footer "<N> Markdown files" with the number of listed files. (verify: unit)

### P1 — Document preview
- [ ] AC-17 WHEN the user selects a file, the Project Context page shall show its rendered Markdown in a read-only preview. (verify: unit)
- [ ] AC-18 WHEN a document is shown, its header shall show the path, "≈ <N> tokens per prompt" and "Used by <N> agents" with a plural form. (verify: unit)
- [ ] AC-19 IF reading the document returns 404, THEN the Project Context page shall show "This file no longer exists" with a Refresh button. (verify: unit)
- [ ] AC-20 IF reading the document returns `context_doc_too_large`, THEN the Project Context page shall show "Too large to attach (over 64 KB)" without attach controls. (verify: unit)
- [ ] AC-21 IF reading the document returns `context_doc_unreadable`, THEN the Project Context page shall show "Can’t read this file (not UTF-8)" without attach controls. (verify: unit)
- [ ] AC-22 The Project Context page shall show no Edit mode, New file, New folder, Upload or coverage ring control. (verify: unit)

### P1 — Attach tabs
- [ ] AC-23 WHEN a document is shown, the Project Context page shall show tabs "Agents (<n>)" and "Skills (<n>)", where `<n>` is the number of agents or skills it is attached to directly. (verify: unit)
- [ ] AC-24 WHEN the Agents or Skills tab is open, the tab shall list every agent or skill of the workspace with an attach switch. (verify: unit)
- [ ] AC-25 WHEN the user turns a switch on, the Project Context page shall send the attach request for that document and target. (verify: unit)
- [ ] AC-26 WHEN the user turns a switch off, the Project Context page shall send the detach request for that document and target. (verify: unit)
- [ ] AC-27 WHEN the user toggles a switch, the switch shall show the new state before the response arrives. (verify: unit)
- [ ] AC-28 IF an attach or detach request fails, THEN the Project Context page shall return the switch to its previous state and show an error toast. (verify: unit)
- [ ] AC-29 WHILE an agent receives the document through a linked skill, its row shall show "via <skill name>". (verify: unit)
- [ ] AC-30 The Agents tab shall show on each agent row the agent's total "≈ <N> tokens" of project context for this repo. (verify: unit)
- [ ] AC-31 WHERE an agent uses the `map-reduce` or `auto` strategy, its row shall show the label "× per file" with a tooltip that the context repeats in every per-file call. (verify: unit)
- [ ] AC-32 WHILE a skill is globally disabled, its row shall show the text "disabled — not sent". (verify: unit)
- [ ] AC-33 WHEN an attach or detach succeeds, the Project Context page shall reload "Used by <N> agents", the tab counts and the agent token totals from the API. (verify: unit)

### P1 — Run trace
- [ ] AC-34 WHEN a trace includes context documents, the "Specs read" row shall list each path with its token count and the total. (verify: unit)
- [ ] AC-35 WHEN a trace has skipped documents, the "Specs read" row shall list each skipped path with its reason as text. (verify: unit)
- [ ] AC-36 WHEN the user opens the "Project context (dynamic)" prompt block, the trace shall show the full project context text sent to the model in the existing searchable modal. (verify: unit)
- [ ] AC-37 IF a trace was stored before this feature, THEN the "Specs read" row shall render as it does today, without an error. (verify: unit)

### P1 — Safe rendering
- [ ] AC-38 The Project Context page shall render document Markdown without raw HTML, with inert images and with only safe link URLs. (verify: unit)
- [ ] AC-39 The Project Context page and the trace shall render file paths and skip reasons as plain text. (verify: unit)

## Edge cases
- EC-1 No repo selected → choose-a-repo prompt (→ AC-3).
- EC-2 Clone missing or still cloning → "Clone not available" with the Refresh / Resync hint (→ AC-7).
- EC-3 Repo with no `.md` files → empty state (→ AC-8).
- EC-4 More than 2,000 Markdown files → truncation notice plus filter (→ AC-9, AC-11).
- EC-5 Very long or deeply nested paths → ellipsis with full-path tooltip (→ AC-12).
- EC-6 File removed between listing and selection → "This file no longer exists" (→ AC-19).
- EC-7 Attached document deleted from the repo → "Missing (n)" group with Detach (→ AC-14, AC-15).
- EC-8 Document over 64 KB or not UTF-8 → message, no attach controls (→ AC-20, AC-21).
- EC-9 Attach request fails or the user goes offline → switch reverts, toast (→ AC-28).
- EC-10 Agent gets the document only through a skill → "via <skill>" row (→ AC-29).
- EC-11 Skill disabled → "disabled — not sent" and not counted in "Used by" (→ AC-32, AC-33).
- EC-12 Map-reduce agent → "× per file" warning (→ AC-31).
- EC-13 Old trace without new fields → rendered as today (→ AC-37).
- EC-14 Upstream docs changed → the user runs the repo Refresh / Resync, not a page action (→ AC-13, NG-4).
- EC-15 Two quick toggles on the same switch → each toggle sends its request and the final state comes from the reload after success (→ AC-27, AC-33).

## Non-functional requirements
- NFR-1 performance — the tree renders 2,000 files and the filter updates the visible list within 200 ms of the last keystroke on a mid-range laptop (verify: manual)
- NFR-2 cost — opening the page, previewing and toggling attachments make 0 model calls (verify: unit)
- NFR-3 security — document text renders only through the safe Markdown renderer, with no raw HTML injection (AC-38, AC-39) (verify: unit)
- NFR-4 compatibility — traces stored before this feature render without errors, and the client copy of `@devdigest/shared` matches the server copy for every changed contract (AC-37) (verify: unit, contract)
- NFR-5 observability — n/a: the client adds no logging; failed requests surface as the error state or a toast (AC-5, AC-28)
- NFR-6 testing — component tests use mocked API responses and no real network, LLM or GitHub call (verify: unit)
- NFR-7 a11y — every attach switch is a keyboard-operable switch with the accessible name "Attach <path> to <agent or skill>"; the tree is navigable by keyboard, the selected file has `aria-current`, and focus is visible (verify: unit)
- NFR-8 a11y — "Missing", "disabled — not sent", "× per file" and skip reasons are conveyed by text, never by color alone (AC-31, AC-32, AC-35) (verify: unit)
- NFR-9 i18n — every new string comes from the `context` and `runs` message namespaces; the obsolete edit, save and `.devdigest/specs/` strings are removed (verify: unit)
- NFR-10 i18n — token counts and sizes use locale number formatting (`1,240`), and "Used by <N> agents" and "<N> Markdown files" use plural rules (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Markdown tree, sizes, used-by counts, missing entries, `clone_available`, `truncated` | server · `GET /repos/:id/context` (SPEC-13) | repo clone + DevDigest DB | ≤ 2,000 files; reloaded on Refresh; no model call |
| Document text, tokens, per-agent and per-skill attach state, agent token totals, strategy, skill enabled flag | server · `GET /repos/:id/context/file?path=` (SPEC-13) | repo clone + DevDigest DB | ≤ 64 KB; no model call |
| Attach / detach | server · `PUT` / `DELETE /repos/:id/context/attachments` (SPEC-13) | DevDigest DB | idempotent 204 |
| Trace: included paths, tokens, skipped entries, project context text | server · run trace, `RunTrace.specs_read`, `PromptAssembly.specs` + new optional fields (SPEC-13) | stored trace | old traces lack the new fields |
| Active repo | app shell | URL | no repo = choose-a-repo prompt |

```mermaid
sequenceDiagram
  autonumber
  participant U as Workspace user
  participant P as Project Context page
  participant API as API
  U->>P: open page
  P->>API: GET /repos/:id/context
  API-->>P: files, missing, clone_available, truncated
  U->>P: select a file
  P->>API: GET /repos/:id/context/file?path=
  API-->>P: text, tokens, agents, skills
  U->>P: toggle a switch
  P->>P: show new state
  P->>API: PUT or DELETE /repos/:id/context/attachments
  alt 204
    P->>API: reload document and listing
  else error
    P->>P: revert switch, show toast
  end
```

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Document Markdown text | Written by anyone with push access to the repo | Safe Markdown rendering: no raw HTML, inert images, safe URLs | AC-38 |
| File paths and names | Repo file names can hold `<`, quotes or Unicode | Rendered as plain text only | AC-39, AC-12 |
| Project context text in the trace | Repo text that was sent to the model | Shown as plain text in the existing modal | AC-36, AC-39 |

## Open questions
- Q-1 Final route and field names follow SPEC-13 Q-1 — non-blocking — для planner — the client uses whatever names the server spec settles, with both `@devdigest/shared` copies in sync.
- Q-2 A separate "Cloning…" state needs the server to tell cloning apart from no clone (SPEC-13 Q-2) — non-blocking — для planner — show the single "Clone not available" state in M5.
- Q-3 NFR-1 is checked by hand because a component test cannot measure render time reliably — non-blocking — для planner — a manual check with a 2,000-file fixture.
