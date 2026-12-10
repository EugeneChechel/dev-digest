# Spec: Conventions Extractor (client)
Spec ID: SPEC-20
Status: approved
Supersedes: —
Milestone: M2 · Related: SPEC-19 ([specs/server/M2-conventions-extractor.md](../server/M2-conventions-extractor.md)), SPEC-05 ([specs/client/M2-skills.md](M2-skills.md)) · Design: `screen_conv_conf.jsx` (ConventionCard, ScreenConventions), `chrome.jsx` (SKILLS LAB nav), `data.jsx` (CONVENTIONS), artboards "Conventions (N7)" and "Conventions · empty"; L02 task screenshots (candidate card states, page header, Create skill modal, Skills page card, trace)

## Problem and user
A workspace user who wants reviewer agents to follow a repo's house rules has no screen
for it. The design has a Conventions page, and the copy for it exists, but the client has
no route, no nav item (the shell only highlights a `/conventions` path) and no way to
create a skill from extracted rules. The design also shows only the ideal state: no scan
in progress, no failure, no stale or degraded state, and a per-card "Accept as Skill"
that does not match the accept-then-create flow of the task.

With this feature the Conventions page of a repo runs a convention scan (SPEC-19), shows
each convention candidate with its rule, category, evidence (`path:start-end` linking to
GitHub at the scanned commit, and the real snippet) and confidence, and lets the user
accept, reject, undo and edit candidates. The user then opens the Create skill modal,
picks accepted candidates, edits the name, description, type, enabled flag and the
merged body, and saves one skill per save. The skill then appears on the Skills page
with source "Extracted", links to agents on the existing Skills tab and shows in the
run trace (SPEC-05).

```mermaid
flowchart TD
  nav[SKILLS LAB · Conventions] --> page{Scan exists?}
  page -- no --> empty[Empty state · Run extraction]
  empty --> scanning[Scanning…]
  page -- yes --> list[Candidates · filter · counter]
  list --> rescan[Re-scan] --> scanning
  scanning -- ok --> list
  scanning -- error --> failed[Extraction failed + reason + Retry]
  list --> decide[Accept / Reject / Undo / Edit / Accept all / Reject all]
  decide --> list
  list -- at least 1 accepted --> modal[Create skill modal]
  modal -- Create skill --> saved[Toast · Open skill · Link to an agent]
  modal -- Cancel --> list
```

### Task acceptance map
| Task item | Priority | AC |
|---|---|---|
| Run extraction and see the candidate list | P1 | AC-3, AC-8, AC-13 |
| Accept or reject each candidate | P1 | AC-21, AC-22, AC-23 |
| Create a skill from accepted candidates, rejected excluded | P1 | AC-37, AC-39, AC-50 |
| Evidence is file + snippet; click opens the file on GitHub | P2 | AC-16, AC-17, AC-18 |
| Edit a candidate's text; edit the skill name, description and body before save | P2 | AC-26 … AC-30, AC-43, AC-44 |
| Several skills from accepted candidates | P3 | AC-38, AC-39, AC-55 |
| Empty state before the first run, clear error when it failed | P3 | AC-4, AC-10, AC-11 |
| Copy from the conventions messages | P3 | NFR-8 |

## Goals / Non-goals
**Goals**
- G-1 Give every repo a Conventions page, reachable from the SKILLS LAB nav, that runs and re-runs a convention scan and shows every scan state honestly.
- G-2 Show each convention candidate with its rule, category, grounded evidence linked to GitHub, confidence and decision, and let the user accept, reject, undo and edit it.
- G-3 Let the user create one or more skills from chosen accepted candidates in a modal where everything is editable and the skill is off by default.
- G-4 Keep the page accessible and every string translatable.

**Non-goals**
- NG-1 Linking agents inside the modal; the toast leads to the existing agent Skills tab.
- NG-2 Updating an existing skill from candidates; the modal only creates.
- NG-3 Editing the evidence or the category of a candidate.
- NG-4 A `g`-key shortcut for the Conventions page.
- NG-5 Changing the Skills page, the skill editor, the agent Skills tab or the trace; they show the new skill with their current behaviour.
- NG-6 Live updates by SSE; the page polls only while a scan runs.

## User stories
- US-1 As a workspace user, I want a Conventions entry in SKILLS LAB that opens the page of the active repo, so that I find the feature. (G-1 → AC-1, AC-2, AC-56)
- US-2 As a workspace user, I want to run and re-run extraction and see whether it is running, failed, degraded or stale, so that I know what the list means. (G-1 → AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12)
- US-3 As a workspace user, I want each candidate with its rule, category, evidence, confidence and status, so that I can judge it. (G-2 → AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20)
- US-4 As a workspace user, I want to accept, reject, undo and edit candidates, one by one or all pending at once, so that only rules I agree with go into a skill. (G-2 → AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-35)
- US-5 As a workspace user, I want a modal that merges chosen accepted candidates into an editable skill, off by default, so that I review the text before it reaches an agent's prompt. (G-3 → AC-36, AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45, AC-46, AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54)
- US-6 As a workspace user, I want to create a second skill from the remaining accepted candidates and see which skill each one is in, so that I can split rules across skills. (G-3 → AC-38, AC-55)
- US-7 As a keyboard or screen reader user, I want every control reachable and every state announced, so that I can use the page without a mouse or colour. (G-4 → AC-57, AC-58, AC-59, AC-60)

## Acceptance criteria (EARS)
Page states (data comes only from `GET /repos/:id/conventions/candidates`, SPEC-19):

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> LoadError : GET fails
  LoadError --> Loading : Retry
  Loading --> Empty : scan null
  Loading --> List : scan done or failed
  Loading --> Scanning : scan running
  Empty --> Scanning : Run extraction
  List --> Scanning : Re-scan
  Scanning --> List : 200
  Scanning --> ScanError : 4xx or 5xx
  ScanError --> Scanning : Retry
  ScanError --> List : previous candidates shown
```

### P1 — Navigation and page states
- [ ] AC-1 The app shell shall show a "Conventions" item in the SKILLS LAB nav group that links to `/repos/:repoId/conventions` of the active repo. (verify: unit)
- [ ] AC-2 WHILE the path is `/repos/:repoId/conventions`, the app shell shall mark the "Conventions" nav item active. (verify: unit)
- [ ] AC-3 The Conventions page shall show the heading "Conventions in" followed by the repo full name in monospace. (verify: unit)
- [ ] AC-4 WHILE the repo has no convention scan, the Conventions page shall show the empty state "No conventions extracted yet" with its body and a "Run extraction" button. (verify: unit)
- [ ] AC-5 WHILE the candidates load, the Conventions page shall show a loading skeleton of candidate cards. (verify: unit)
- [ ] AC-6 IF loading the candidates fails, THEN the Conventions page shall show "Could not load conventions." with a Retry button. (verify: unit)
- [ ] AC-7 IF the repo does not exist or is not in the workspace (404), THEN the Conventions page shall show a "Repo not found" state with a link to add a repo. (verify: unit)
- [ ] AC-8 WHEN the user activates "Run extraction" or "Re-scan", the Conventions page shall send exactly one `POST /repos/:id/conventions/extract` and show the button as "Scanning…" and disabled until the request ends. (verify: unit)
- [ ] AC-9 WHILE the latest convention scan has `status: running` (for example started in another tab), the Conventions page shall re-fetch the candidates every 5 s until the status changes. (verify: unit)
- [ ] AC-10 IF a scan request fails, THEN the Conventions page shall show "Extraction failed" with the message of the Reference table "Scan errors" for its code and a Retry button. (verify: unit)
- [ ] AC-11 WHILE a scan fails or runs, the Conventions page shall keep the previous candidates visible. (verify: unit)
- [ ] AC-12 WHILE the response has `stale: true`, the Conventions page shall show "Repo changed since the last scan" with a Re-scan action. (verify: unit)
- [ ] AC-13 WHEN the latest scan is `done`, the Conventions page shall show the subtitle "Detected from {sampled_files} sample files · last scan {relative time}". (verify: unit)
- [ ] AC-14 WHILE the latest scan has an `index_status` other than `full`, the Conventions page shall show a degraded notice with that status and the hint to Resync the repo. (verify: unit)
- [ ] AC-15 WHEN the latest scan dropped candidates, the Conventions page shall show "{n} dropped as ungrounded" with the count per drop reason in a tooltip or expandable line. (verify: unit)

### P1 — Candidate card
- [ ] AC-16 The candidate card shall show the rule, the category tag, the evidence header `{evidence_path}:{evidence_start_line}-{evidence_end_line}`, the evidence snippet as monospace plain text, and the confidence as a bar with the text "{percent}% confidence". (verify: unit)
- [ ] AC-17 The evidence header shall link to `https://github.com/{full_name}/blob/{scan sha}/{evidence_path}#L{start}-L{end}` in a new tab, with every path segment URL-encoded. (verify: unit)
- [ ] AC-18 IF the latest scan has no SHA, THEN the evidence header shall link to the repo's default branch in place of the SHA. (verify: unit)
- [ ] AC-19 WHEN the user activates the copy button of a card, the candidate card shall copy the evidence snippet to the clipboard and announce "Copied". (verify: unit)
- [ ] AC-20 WHILE a candidate is in a skill, the candidate card shall show "In skill: {name}" linking to that skill's page. (verify: unit)

### P1 — Decisions
- [ ] AC-21 WHEN the user activates Accept on a candidate, the Conventions page shall send `PATCH …/candidates/:candidateId` with `status: accepted`. (verify: unit)
- [ ] AC-22 WHEN the user activates Reject on a candidate, the Conventions page shall send `PATCH …/candidates/:candidateId` with `status: rejected`. (verify: unit)
- [ ] AC-23 WHILE a candidate is `accepted`, the candidate card shall show the badge "✓ Accepted" and a green border. (verify: unit)
- [ ] AC-24 WHILE a candidate is `rejected`, the candidate card shall show the badge "× Rejected" and a dimmed body. (verify: unit)
- [ ] AC-25 WHEN the user activates Undo on an accepted or rejected candidate, the Conventions page shall send `PATCH …/candidates/:candidateId` with `status: pending`. (verify: unit)
- [ ] AC-26 WHEN the user activates Edit on a candidate, the candidate card shall replace the rule with a text field holding the current rule and a character counter of at most 500. (verify: unit)
- [ ] AC-27 WHEN the user saves an edited rule (Save or Ctrl/Cmd+Enter), the Conventions page shall send `PATCH …/candidates/:candidateId` with the new `rule`. (verify: unit)
- [ ] AC-28 WHEN the user cancels an edit (Cancel or Esc), the candidate card shall restore the stored rule. (verify: unit)
- [ ] AC-29 WHILE the edited rule is empty after trimming or longer than 500 characters, the candidate card shall disable Save. (verify: unit)
- [ ] AC-30 WHILE a candidate has `edited: true`, the candidate card shall show an "Edited" tag. (verify: unit)
- [ ] AC-31 IF a candidate action fails, THEN the candidate card shall show the error inline and keep the text the user typed. (verify: unit)
- [ ] AC-32 IF a candidate action returns 404, THEN the Conventions page shall re-fetch the list and show "This candidate was replaced by a new scan." (verify: unit)
- [ ] AC-33 WHILE at least one candidate is `pending`, the Conventions page shall show "Accept all ({n})" and "Reject all", which send the bulk actions `accept_pending` and `reject_pending`. (verify: unit)
- [ ] AC-34 WHILE no candidate is `pending` and at least one accepted candidate is in no skill, the Conventions page shall show "Deselect all", which sends the bulk action `reset_accepted`. (verify: unit)
- [ ] AC-35 The Conventions page shall show the counter "{accepted} of {total} accepted" and a filter All / Pending / Accepted / Rejected with the count of each. (verify: unit)

### P1 — Create skill modal
- [ ] AC-36 WHILE no candidate is `accepted`, the Conventions page shall disable the "Create skill" button. (verify: unit)
- [ ] AC-37 WHEN the user activates "Create skill", the Conventions page shall open the modal "Create skill from conventions" with the subtitle "Merged from {n} accepted conventions in {full_name}. Everything below is editable before you save." (verify: unit)
- [ ] AC-38 The Create skill modal shall list every accepted candidate with a checkbox, checked by default for candidates in no skill, and show the skill name of the others. (verify: unit)
- [ ] AC-39 The Create skill modal shall never list a `pending` or `rejected` candidate. (verify: unit)
- [ ] AC-40 WHEN the modal opens, the Create skill modal shall fill Name with `repo-conventions`, Description with "{n} house conventions extracted from {full_name}", Type with `convention` and Enabled with off. (verify: unit)
- [ ] AC-41 The Create skill modal shall show above the Enabled toggle the hint "Off by default — review the merged body before it reaches an agent's prompt." (verify: unit)
- [ ] AC-42 WHEN the modal opens, the Create skill modal shall fill the body by the format of the Reference "Default skill body" from the checked candidates, with no model call. (verify: unit)
- [ ] AC-43 WHILE the user has not edited the body, WHEN the name or the checked candidates change, the Create skill modal shall rebuild the body by the Reference "Default skill body". (verify: unit)
- [ ] AC-44 WHILE the user has edited the body, WHEN the checked candidates change, the Create skill modal shall keep the body and show "Body edited — Regenerate body". (verify: unit)
- [ ] AC-45 The Create skill modal shall show the body under a header `{name}.md` with an "unsaved" pill and the approximate token count of the body. (verify: unit)
- [ ] AC-46 WHILE the name is not a slug (lowercase letters, digits and single dashes, 1–80 characters), the Create skill modal shall disable "Create skill" and show the hint "A slug — lowercase letters, digits and dashes." as an error. (verify: unit)
- [ ] AC-47 WHILE a skill with the same name exists in the workspace, the Create skill modal shall show the warning "A skill named {name} already exists; a new one will be created." without disabling save. (verify: unit)
- [ ] AC-48 WHILE description or body is empty, or no candidate is checked, the Create skill modal shall disable "Create skill". (verify: unit)
- [ ] AC-49 WHEN the user activates "Create skill", the Create skill modal shall send exactly one `POST /repos/:id/conventions/skills` with the name, description, type, body, enabled flag and checked candidate ids, and disable the button until the request ends. (verify: unit)
- [ ] AC-50 WHEN the skill is created, the Conventions page shall close the modal, refresh the candidates and show a toast with "Open skill" and "Link to an agent" actions. (verify: unit)
- [ ] AC-51 IF the create request fails, THEN the Create skill modal shall stay open with all fields kept and show the error message. (verify: unit)
- [ ] AC-52 WHEN the user activates Cancel or Esc with no edits, the Create skill modal shall close without a request. (verify: unit)
- [ ] AC-53 WHEN the user activates Cancel or Esc after editing a field, the Create skill modal shall ask "Discard changes?" before it closes. (verify: unit)
- [ ] AC-54 WHILE the modal is open, the Create skill modal shall keep focus inside it and return focus to the "Create skill" button when it closes. (verify: unit)
- [ ] AC-55 WHEN a skill is created from some accepted candidates, the Create skill modal shall open next time with only the candidates still in no skill checked. (verify: unit)
- [ ] AC-56 WHEN the user follows "Open skill" from the toast, the Skills page shall show the new skill with type `convention`, source label "Extracted" and its enabled state. (verify: e2e)

### P2 — Accessibility
- [ ] AC-57 The candidate card shall expose the confidence bar as a meter with its value and the percent as text, so colour never carries the value alone. (verify: unit)
- [ ] AC-58 The candidate card shall give every icon-only control (copy, undo, external link) an accessible name. (verify: unit)
- [ ] AC-59 WHEN a scan ends, the Conventions page shall announce the result ("{kept} candidates found" or the error) in a polite live region. (verify: unit)
- [ ] AC-60 The Conventions page shall let the user reach and operate every control of the page, the cards and the modal with the keyboard alone, with a visible focus ring. (verify: unit, manual)

### Reference
**Default skill body** (built by the client from the checked candidates; `{name}` is the Name field):

    # {name}

    House conventions detected in this repo. Flag changes that violate any rule below and cite the offending `file:line`.

    ## {category}
    {rule}
    Detected in `{evidence_path}:{evidence_start_line}-{evidence_end_line}`.

    {next rule of the same category, same two lines}

    ## {next category}
    …

Categories are ordered by the highest confidence among their checked candidates (descending, ties by category name); rules inside a category by confidence descending, then rule text.

**Scan errors** (code from SPEC-19 → message):

| Code | Message |
|---|---|
| `no_api_key` | "No API key for {provider}. Add one in Settings → API Keys." with a link |
| `conventions_clone_unavailable` | "The repo is not cloned yet. Sync it, then run extraction again." |
| `conventions_no_samples` | "No files to analyse: the repo has no indexed source files or lint configs. Resync the repo." |
| `conventions_scan_running` | "A scan of this repo is already running." (the page switches to polling, AC-9) |
| `conventions_model_failed` | "The model did not answer. Try again." |
| `conventions_model_output_invalid` | "The model returned an unusable answer. Try again." |
| `scan_interrupted` | "The last scan was interrupted. Run it again." |
| 429 | "Too many scans. Wait a minute and try again." |

## Edge cases
- EC-1 No active repo → nav item resolves to an unknown repo → "Repo not found" with an add-repo link (→ AC-7).
- EC-2 Repo never scanned → empty state (→ AC-4).
- EC-3 Scan started in another tab → page shows Scanning and polls (→ AC-9).
- EC-4 User leaves and returns during a scan → GET shows `running`, page polls (→ AC-9).
- EC-5 Scan fails after earlier success → error with reason, old candidates stay (→ AC-10, AC-11).
- EC-6 Scan finds nothing or all dropped → list empty with "{n} dropped as ungrounded" and Re-scan (→ AC-15).
- EC-7 Index partial or off → degraded notice with Resync hint (→ AC-14).
- EC-8 New commits after the scan → stale notice (→ AC-12).
- EC-9 Long rule or 20-line snippet → rule wraps, snippet scrolls horizontally inside its box (→ AC-16).
- EC-10 Path with spaces or `#` → segments URL-encoded in the GitHub link (→ AC-17).
- EC-11 Old scan without SHA → link to the default branch (→ AC-18).
- EC-12 Candidate replaced by a parallel re-scan while editing → 404 → list refresh and notice (→ AC-32).
- EC-13 Network error while saving an edit → inline error, typed text kept (→ AC-31).
- EC-14 All candidates decided → only "Deselect all" (if any accepted is in no skill) (→ AC-34).
- EC-15 Name `Repo Conventions` → slug error, save disabled (→ AC-46).
- EC-16 Name already used → warning, save allowed (→ AC-47).
- EC-17 Double click on "Create skill" → one request (→ AC-49).
- EC-18 User unchecks all candidates → save disabled (→ AC-48).
- EC-19 User edits the body, then changes the selection → body kept, regenerate offered (→ AC-44).
- EC-20 Second skill from remaining accepted candidates → only those checked by default (→ AC-55).
- EC-21 Skill deleted elsewhere → card shows no "In skill" after refresh (→ AC-20).
- EC-22 Skill saved disabled → it shows disabled on the Skills page and does not reach a prompt until enabled (→ AC-41, AC-56).

## Non-functional requirements
- NFR-1 performance — with stored candidates the page shows the list within 1 s on the dev stack for 50 candidates; polling while a scan runs sends at most 1 GET per 5 s (AC-9). (verify: unit, manual)
- NFR-2 cost — opening or reloading the page sends 0 `POST …/extract`; each Run extraction, Re-scan or Retry activation sends exactly 1; the default body is built with 0 model calls (AC-8, AC-42). (verify: unit)
- NFR-3 security — rules, categories, snippets and paths render as plain text, never as HTML or Markdown; GitHub links use URL-encoded path segments and open with `noopener`; the skill is created disabled unless the user turns Enabled on (AC-16, AC-17, AC-40). (verify: unit)
- NFR-4 compatibility — the client imports only types from `@devdigest/shared` and mirrors runtime limits locally, so the production build works; the Skills page, skill editor, agent Skills tab and trace keep their behaviour (NG-5). (verify: unit, manual)
- NFR-5 observability — n/a: scans are logged by the API (SPEC-19 NFR-5); the page shows the scan status, counts and error code from the response (AC-10, AC-15).
- NFR-6 testing — hermetic: component tests render every page state, the card states and the modal with a mocked API, using `fireEvent`; `pnpm test` and `pnpm typecheck` pass in `client/`; one e2e journey on the hermetic stack opens the page and shows the empty state and the `no_api_key` scan error (AC-4, AC-10). (verify: unit, e2e)
- NFR-7 a11y — WCAG 2.2 AA for the page, cards and modal: status by text badge not colour alone, confidence as a meter with text, named icon controls, focus trap in the modal, live region for scan results (AC-57, AC-58, AC-59, AC-60). (verify: unit, manual)
- NFR-8 i18n — no hard-coded user-facing string on the page, cards or modal; all copy comes from the `conventions` messages (extended with the new strings), plurals use ICU, percents and relative times use the `next-intl` formatters. (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| Candidates, scan, stale | server conventions · `GET /repos/:id/conventions/candidates` (`ConventionCandidatesResponse`) | SPEC-19 | no model call; polled every 5 s only while `running` |
| Scan | server conventions · `POST /repos/:id/conventions/extract` | SPEC-19 | one model call per activation, up to 60 s |
| Decisions and edits | server conventions · `PATCH …/candidates/:candidateId`, `POST …/candidates/bulk` | SPEC-19 | no model call |
| Skill creation | server conventions · `POST /repos/:id/conventions/skills` → `Skill` | SPEC-19 | no model call |
| Existing skill names | server skills · `GET /skills` | SPEC-04 | for the duplicate-name warning |
| Repo full name, default branch | repo list of the app shell | repos | for the heading and GitHub links |

```mermaid
sequenceDiagram
  participant U as User
  participant P as Conventions page
  participant API as API
  U->>P: open /repos/:repoId/conventions
  P->>API: GET /repos/:id/conventions/candidates
  API-->>P: scan + candidates (or scan null)
  U->>P: Run extraction / Re-scan
  P->>API: POST /repos/:id/conventions/extract
  alt 200
    API-->>P: candidates
  else 409 running
    loop every 5 s while running
      P->>API: GET candidates
    end
  else 4xx / 5xx
    API-->>P: error code (shown, old list kept)
  end
  U->>P: Accept / Reject / Undo / Edit / bulk
  P->>API: PATCH candidate or POST bulk
  U->>P: Create skill (modal, edit, save)
  P->>API: GET /skills (name warning)
  P->>API: POST /repos/:id/conventions/skills
  API-->>P: 201 Skill
  P-->>U: toast: Open skill · Link to an agent
```

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Rule, category, snippet, path from the API | Model output over repo files | Plain text rendering, no HTML or Markdown; path segments URL-encoded in links | AC-16, AC-17 |
| Default skill body | Built from model-derived rule text | Shown in full and editable before save; skill off by default with the review hint | AC-40, AC-41, AC-42 |
| User input (rule edit, skill fields) | User text | Length and slug checks before send; server validates again (SPEC-19) | AC-29, AC-46, AC-48 |

## Open questions
- Q-1 The L02 screenshots show the counter variant "Deselect all · 3 of 3 accepted"; AC-34 reads "Deselect all" as returning accepted candidates that are in no skill to pending — non-blocking — user — confirm this meaning. **Resolved 2026-12-09: confirmed by user.**
- Q-2 Where the token count of the body comes from (same estimate as the skill editor) — non-blocking — для planner — reuse the existing estimate of the Skills editor.
- Q-3 AC-60 keyboard reach is partly manual: focus-ring visibility cannot be asserted in jsdom — non-blocking — user — accept unit tests for focus order plus a manual check.
