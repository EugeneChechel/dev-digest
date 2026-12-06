# Spec: PR Why + Risk Brief (client)
Spec ID: SPEC-18
Status: implemented
Supersedes: —
Milestone: M5 · Related: SPEC-17 ([specs/server/M5-pr-brief.md](../server/M5-pr-brief.md)), SPEC-07 ([specs/client/M3-intent-layer.md](M3-intent-layer.md)), SPEC-09 ([specs/client/M4-smart-diff.md](M4-smart-diff.md)), SPEC-12 ([specs/client/M4-blast-radius.md](M4-blast-radius.md)) · Design: `screen_pr_detail.jsx` (BriefCard, RiskPillRow), `findings.jsx` (VerdictBanner), artboards "PR Detail · Overview (Brief)", "PR Detail · Files changed (diff)"

## Problem and user
A reviewer who opens someone else's PR lands on the Overview tab and sees the INTENT
card and the Blast radius card, but nothing tells them in one place why the PR exists,
what is risky in it and which lines to read first. The design shows a brief with a
summary and risk pills, but only in its ideal state: it has no Generate button, no
review focus list, no loading, error, stale or "missing data" state, and its summary
is the review verdict summary, not a brief.

With this feature the Overview tab shows a PR Brief block. While no PR brief exists it
offers Generate brief. After one click the reviewer sees a summary (what and why),
risk areas (each with a file and a severity) and review focus items (`file:line` and
why, in reading order). A review focus item opens the Files changed tab at that file
and line. The block says honestly which facts the brief was built without, when it is
out of date and what it cost, and a reload shows the same brief without generating it
again.

```mermaid
flowchart LR
  open[Open PR · Overview] --> has{PR brief stored?}
  has -- no --> empty[Generate brief button]
  empty --> gen[Generating: skeleton]
  has -- yes --> brief[Summary · Risk areas · Review focus]
  gen -- 200 --> brief
  gen -- error --> err[Error message, previous brief kept]
  brief --> refresh[Refresh] --> gen
  brief --> focus[Click review focus item]
  focus --> diff[Files changed: file expanded, line scrolled and highlighted]
  diff -- Back --> brief
```

### Task acceptance map
The homework acceptance items this spec owns (process items are not in the spec):

| Task item | Priority | AC |
|---|---|---|
| Overview has a PR Brief block; Generate brief while no brief exists | P1 (demo) | AC-1, AC-2, AC-3 |
| After generation: summary, Risk areas, Review focus; Intent and Blast radius beside it or the missing data named | P1 (demo) | AC-4 … AC-11 |
| Each risk has a title and a file; each focus item shows `file:line` and a reason | P1 (demo) | AC-6, AC-7 |
| Click on a review focus item opens Files changed on that file | P1 (demo) | AC-12, AC-13, AC-14 |
| Reload shows the brief without regeneration; refresh regenerates | P1 (demo) | AC-15, AC-16 |
| Click on a review focus item scrolls the diff to the exact line | P2 | AC-21, AC-22, AC-23 |
| Cache bound to SHA: stale brief marked | P2 | AC-24 |
| Verdict and PR score banner | P3 | AC-31, AC-32 |
| Risk expands to its explanation | P3 | AC-33 |
| Click on a risk file goes to Files changed | P3 | AC-34 |
| "File not in this PR's diff" | P3 | AC-35, AC-36 |
| Skeleton while generating | P3 | AC-37 |
| Labels from `messages/en/brief.json` | P3 | AC-38 |

## Goals / Non-goals
**Goals**
- G-1 Show a PR Brief block on the Overview tab that generates, shows and regenerates the PR brief: summary, risk areas, review focus.
- G-2 Take the reviewer from a review focus item (and from a risk file) to that file and line in the Files changed tab, and back.
- G-3 Show every state of the block honestly: loading, no brief, generating, error, stale, missing inputs, trimmed input, empty lists.
- G-4 Make the block usable by keyboard and screen reader and fully translatable.

**Non-goals**
- NG-1 Changing the INTENT card or the Blast radius card; they stay as they are, next to the brief (SPEC-07, SPEC-12).
- NG-2 Hiding or renaming the INTENT card "Risk areas" chips (see Open questions).
- NG-3 Prior PRs in the brief; the history stays in the Blast radius card.
- NG-4 Live updates (SSE or polling) of the brief; the block updates from the `POST` response and the next load.
- NG-5 Rendering model text as Markdown or HTML.
- NG-6 Pixel-perfect design; a plain list layout is acceptable.

## User stories
- US-1 As a reviewer, I want a Generate brief button on the Overview tab, so that I get a brief of the PR in one click. (G-1 → AC-2, AC-3, AC-4)
- US-2 As a reviewer, I want a summary, risk areas with files and review focus items with lines, so that I know why the PR exists and where to start. (G-1 → AC-5, AC-6, AC-7, AC-9, AC-10)
- US-3 As a reviewer, I want the brief to say which facts it lacked, so that I can judge it and fix the gap. (G-3 → AC-11, AC-26)
- US-4 As a reviewer, I want to click a review focus item and land on that line in Files changed, so that I start reading where the brief points. (G-2 → AC-12, AC-13, AC-14, AC-21, AC-22, AC-23, AC-25)
- US-5 As a reviewer, I want the same brief after a reload and a refresh button to regenerate it, so that I do not pay twice and can update it after new commits. (G-1 → AC-15, AC-16, AC-17, AC-24)
- US-6 As a reviewer, I want clear errors that keep my previous brief, so that a failed refresh never loses it. (G-3 → AC-18, AC-19, AC-20)
- US-7 As a workspace user, I want to see the model and cost of the brief and whether its input was trimmed, so that I know what it cost and how complete it is. (G-3 → AC-27, AC-28, AC-29)
- US-8 As a reviewer, I want the verdict, risk explanations, risk file links and a skeleton while it generates, so that the Overview reads like the design. (G-1, G-2 → AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37)
- US-9 As a keyboard or screen reader user, I want every control reachable and every state announced, so that the block works without a mouse or colour. (G-4 → AC-39, AC-40, AC-41, AC-42)

## Acceptance criteria (EARS)
States of the PR Brief block:

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> LoadError : GET failed
  LoadError --> Loading : Retry
  Loading --> Empty : brief null
  Loading --> Shown : brief stored
  Empty --> Generating : Generate brief
  Shown --> Regenerating : Refresh or Regenerate
  Generating --> Shown : 200
  Regenerating --> Shown : 200 (new brief)
  Generating --> Empty : error (message)
  Regenerating --> Shown : error (previous brief kept, message)
  state Shown {
    [*] --> Current
    [*] --> Stale
  }
```

### P1 — The block and generation (task P1, visible in the demo)
- [ ] AC-1 The Overview tab shall show the PR Brief block above the INTENT card and the Blast radius card, which stay next to each other. (verify: unit)
- [ ] AC-2 WHILE no PR brief is stored, the PR Brief block shall show a short description of what the brief contains and a "Generate brief" button. (verify: unit, e2e)
- [ ] AC-3 WHEN the user activates "Generate brief", the PR Brief block shall call `POST /pulls/:id/brief` once. (verify: unit)
- [ ] AC-4 WHILE a generation request is in progress, the PR Brief block shall disable the Generate brief and refresh controls and label them "Generating…". (verify: unit)
- [ ] AC-5 WHEN `POST /pulls/:id/brief` returns 200, the PR Brief block shall show the returned PR brief without a page reload. (verify: unit)
- [ ] AC-6 The PR Brief block shall show each risk with its title, its kind icon, its severity as text ("High", "Medium" or "Low") with the severity colour, and its first file path. (verify: unit)
- [ ] AC-7 The PR Brief block shall show each review focus item as `<file>:<line> — <reason>`, numbered in the order the API returns. (verify: unit)
- [ ] AC-8 The PR Brief block shall show the summary as the first paragraph of the brief. (verify: unit)
- [ ] AC-9 IF the PR brief has no risks, THEN the PR Brief block shall show "No notable risks flagged." in the Risk areas section. (verify: unit)
- [ ] AC-10 IF the PR brief has no review focus items, THEN the PR Brief block shall show "No review focus items." in the Review focus section. (verify: unit)
- [ ] AC-11 WHILE one or more brief inputs have `status: missing`, the PR Brief block shall show "Generated without:" followed by each missing input with its reason and hint from the Reference table "Missing inputs". (verify: unit)
- [ ] AC-12 WHEN the user activates a review focus item, the PR page shall open the Files changed tab with the URL `?tab=diff&file=<path>&line=<line>`. (verify: unit, e2e)
- [ ] AC-13 WHEN the Files changed tab opens with a `file` parameter, the Files changed tab shall expand the role group and the file card of that file, even when they are collapsed by default. (verify: unit, e2e)
- [ ] AC-14 WHEN the Files changed tab opens with a `file` parameter, the Files changed tab shall scroll that file card into view in both Smart and Original order. (verify: unit, e2e)
- [ ] AC-15 WHEN the user opens or reloads the PR page while a PR brief is stored, the PR Brief block shall show that brief from `GET /pulls/:id/brief` without calling `POST /pulls/:id/brief`. (verify: unit, e2e)
- [ ] AC-16 WHEN the user activates the refresh control in the PR Brief block header, the PR Brief block shall call `POST /pulls/:id/brief`. (verify: unit)
- [ ] AC-17 WHILE a regeneration is in progress, the PR Brief block shall keep showing the previous PR brief. (verify: unit)

### P1 — Errors
- [ ] AC-18 IF `GET /pulls/:id/brief` fails, THEN the PR Brief block shall show "Couldn't load the brief." with a Retry button. (verify: unit)
- [ ] AC-19 IF `POST /pulls/:id/brief` fails, THEN the PR Brief block shall show the message of the Reference table "Generation errors" for the returned code. (verify: unit)
- [ ] AC-20 IF a regeneration fails, THEN the PR Brief block shall keep showing the previous PR brief under the error message. (verify: unit)

### P2 — Exact line, stale, metadata
- [ ] AC-21 WHEN the Files changed tab opens with `file` and `line` parameters and that line is on the new side of the file's diff, the Files changed tab shall scroll to that line. (verify: unit, e2e)
- [ ] AC-22 WHEN the Files changed tab scrolls to a requested line, the Files changed tab shall highlight that line and move keyboard focus to it. (verify: unit)
- [ ] AC-23 IF the requested line is not in the file's current diff, THEN the Files changed tab shall scroll to the file header and show "Line <line> is not in the current diff." (verify: unit)
- [ ] AC-24 WHILE the PR brief has `stale: true`, the PR Brief block shall show the stale badge text of the Reference table "Stale reasons" with a Regenerate button. (verify: unit)
- [ ] AC-25 WHEN the user presses the browser Back button after a review focus navigation, the PR page shall return to the Overview tab. (verify: e2e)
- [ ] AC-26 WHEN the user activates the Settings hint of a missing input, the app shall open the Settings page. (verify: unit)
- [ ] AC-27 The PR Brief block shall show "Generated with <model> · <cost> · <relative time>", with "cost unknown" when `cost_usd` is `null`. (verify: unit)
- [ ] AC-28 WHILE the brief metadata has `truncated: true`, the PR Brief block shall show "Input trimmed to fit the budget." (verify: unit)
- [ ] AC-29 WHILE the brief metadata reports dropped risks or review focus items, the PR Brief block shall show "<n> items removed: not in this PR." with their sum. (verify: unit)
- [ ] AC-30 The PR Brief block shall show the brief summary only in the PR Brief block, never inside the verdict banner. (verify: unit)

### P3 — Design extras
- [ ] AC-31 WHERE the PR has a review, the Overview tab shall show the verdict banner (verdict and PR score of the latest review) above the PR Brief block. (verify: unit)
- [ ] AC-32 IF the PR has no review, THEN the Overview tab shall not show the verdict banner. (verify: unit)
- [ ] AC-33 WHEN the user activates a risk, the PR Brief block shall expand it to show its explanation and all its file paths as plain text. (verify: unit)
- [ ] AC-34 WHEN the user activates a risk file path that is a file of the PR, the PR page shall open the Files changed tab with the URL `?tab=diff&file=<path>`. (verify: unit)
- [ ] AC-35 IF the user activates a risk file path that is not a file of the PR, THEN the PR Brief block shall show "File not in this PR's diff" next to that path and stay on the Overview tab. (verify: unit)
- [ ] AC-36 IF the Files changed tab opens with a `file` parameter that is not a file of the PR, THEN the Files changed tab shall show "File not in this PR's diff" above the file list. (verify: unit)
- [ ] AC-37 WHILE the brief is loading, or a first generation is in progress, the PR Brief block shall show a skeleton of the summary, Risk areas and Review focus sections. (verify: unit)
- [ ] AC-38 The PR Brief block shall take every label and message from `messages/en/brief.json` through `next-intl`. (verify: unit)

### P1 — Accessibility
- [ ] AC-39 The PR Brief block shall give the refresh control the accessible name "Regenerate brief". (verify: unit)
- [ ] AC-40 The PR Brief block shall make every review focus item, risk and risk file path reachable and activatable with the keyboard, with a visible focus ring. (verify: unit)
- [ ] AC-41 The PR Brief block shall expose the expanded state of a risk through `aria-expanded`. (verify: unit)
- [ ] AC-42 WHEN a generation starts, succeeds or fails, the PR Brief block shall announce it through a polite live region. (verify: unit)

### Reference
**Missing inputs** (from `inputs[]` of the PR brief; text in `messages/en/brief.json`):

| Input · reason | Shown as | Hint |
|---|---|---|
| `intent` · `not_derived` | Intent (not derived) | "Derive intent in the INTENT card, then regenerate." |
| `blast` · `flag_off` | Blast radius (repo-intel is off) | — |
| `blast` · `index_failed` / `no_data` | Blast radius (repo not indexed) | "Resync the repo, then regenerate." |
| `linked_issue` · `none_found` | Linked issue (none found) | — |
| `linked_issue` · `github_unavailable` | Linked issue (GitHub unavailable) | "Add a GitHub token in Settings." (link, AC-26) |
| `specs` · `not_available` | Specs (Project Context not connected) | — |
| `specs` · `none_attached` | Specs (none attached) | "Attach documents in Project Context." |
| `description` · `empty` | PR description (empty) | — |

**Generation errors** (from SPEC-17 Reference table "Errors"):

| Code | Message |
|---|---|
| `no_api_key` | "Add a {provider} API key in Settings." (link to Settings) |
| `brief_generating` | "A brief is already being generated for this PR." |
| `brief_no_files` | "This PR has no changed files to brief." |
| `brief_model_failed` | "The model did not answer. Try again." |
| `brief_model_output_invalid` | "The model returned an invalid brief. Try again." |
| 429 | "Too many requests. Wait a minute and try again." |
| any other | "Couldn't generate the brief: {message}" |

**Stale reasons**: `head_moved` → "Out of date — new commits since this brief"; `generator_changed` → "Out of date — the brief format changed". Both reasons → both texts.

## Edge cases
- EC-1 No PR brief yet → Generate brief button (→ AC-2).
- EC-2 Brief generated without intent, blast radius, issue or specs → "Generated without:" with reasons and hints (→ AC-11).
- EC-3 All risks or all focus items dropped by the server → empty-section texts and the removed count (→ AC-9, AC-10, AC-29).
- EC-4 Double click on Generate → controls disabled after the first click; a 409 from another tab shows its message (→ AC-4, AC-19).
- EC-5 Refresh fails (no key, timeout, invalid output) → error message, previous brief visible (→ AC-19, AC-20).
- EC-6 New commits after the brief → stale badge + Regenerate; focus lines may be outside the new diff → "Line N is not in the current diff." (→ AC-23, AC-24).
- EC-7 Focus item in a collapsed role group (docs, boilerplate) or a large collapsed file card → group and card expanded (→ AC-13).
- EC-8 Reviewer switched Files changed to Original order → the deep link still scrolls to the file and line (→ AC-14, AC-21).
- EC-9 Risk file that is only in the blast map → "File not in this PR's diff", no navigation (→ AC-35).
- EC-10 Shared or hand-edited URL with an unknown `file` → "File not in this PR's diff" (→ AC-36).
- EC-11 Long paths and long reasons → wrap within the block; the full path stays readable (→ AC-7).
- EC-12 Unknown price → "cost unknown" (→ AC-27).
- EC-13 GET fails → message + Retry (→ AC-18).
- EC-14 PR without a review → no verdict banner (→ AC-32).
- EC-15 User leaves the page during a generation → the server finishes and stores it; the next visit shows it (→ AC-15).
- EC-16 Model text with HTML or Markdown → shown as plain text (→ NG-5).

## Non-functional requirements
- NFR-1 performance — with a stored brief, the PR Brief block shows it within 1 s of the Overview tab opening on the dev stack; a review focus navigation reaches the line within 1 s for a file of up to 2,000 diff lines (AC-15, AC-21). (verify: e2e, manual)
- NFR-2 cost — opening or reloading the PR page sends 0 `POST /pulls/:id/brief` requests; each Generate or refresh activation sends exactly 1 (AC-3, AC-15, AC-16). (verify: unit)
- NFR-3 security — summary, titles, explanations, reasons and paths are rendered as plain text, never as HTML or Markdown; `file` and `line` are URL-encoded in the deep link and matched only against the PR's own files (AC-12, AC-36). (verify: unit)
- NFR-4 compatibility — the INTENT card, the Blast radius card and the Files changed tab keep their current behaviour without the new URL parameters; the client takes only types, no runtime values, from `@devdigest/shared` (AC-1, AC-13). (verify: unit)
- NFR-5 observability — n/a: the generation is logged by the API (SPEC-17 NFR-5); the block shows the model and cost from the brief metadata (AC-27).
- NFR-6 testing — hermetic: unit tests render every state with a mocked API; the e2e journey on the hermetic stack (no LLM) covers the Generate brief button with its `no_api_key` message and the `?tab=diff&file=&line=` deep link to an expanded file and highlighted line (AC-2, AC-13, AC-21). (verify: unit, e2e)
- NFR-7 a11y — WCAG 2.2 AA for the block: severity never by colour alone, keyboard reachable controls, `aria-expanded` on risks, live region for generation states, focus moved to the target line (AC-6, AC-22, AC-39 … AC-42). (verify: unit, manual)
- NFR-8 i18n — no hard-coded user-facing string in the block or the deep link notices; cost and relative time use the `next-intl` number and date formatters (AC-38). (verify: unit)

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes (freshness, limits, model call?) |
|---|---|---|---|
| PR brief, input statuses, metadata, stale | server brief · `GET /pulls/:id/brief` (`PrBriefResponse`) | the stored PR brief (SPEC-17) | no model call on GET |
| New PR brief | server brief · `POST /pulls/:id/brief` (`PrBriefResponse`) | one generation (SPEC-17) | exactly one model call; synchronous, up to about 65 s |
| PR files (for "File not in this PR's diff" and the deep link) | server pulls · `GET /pulls/:id` (`PrDetail.files`) | last PR sync | already loaded by the PR page |
| Smart diff groups | server smart diff · `GET /pulls/:id/smart-diff` | SPEC-08 | to expand the right role group |
| Latest review (verdict, score) | server reviews · the PR's reviews already loaded by the PR page | the latest review | P3 only |
| Intent, blast radius | existing INTENT card and Blast radius card routes | SPEC-06, SPEC-11 | unchanged |

```mermaid
sequenceDiagram
  participant U as Reviewer
  participant B as PR Brief block
  participant API as API
  participant D as Files changed tab
  U->>B: open Overview
  B->>API: GET /pulls/:id/brief
  API-->>B: brief or null (no model call)
  U->>B: Generate brief / refresh
  B->>API: POST /pulls/:id/brief
  alt 200
    API-->>B: new brief
  else 4xx / 5xx
    API-->>B: error code, previous brief kept
  end
  U->>B: click review focus item
  B->>D: ?tab=diff&file=path&line=n
  D->>D: expand group and card, scroll, highlight line
  U->>D: Back
  D-->>B: Overview
```

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Summary, risk titles and explanations, focus reasons | model output from PR author text | plain text only, never HTML or Markdown | AC-8, AC-33 |
| File paths from the brief and the `file` URL parameter | model output and user-editable URL | URL-encoded; matched against the PR files before navigation | AC-12, AC-35, AC-36 |
| `line` URL parameter | user-editable URL | used only if it is on the new side of the file's diff | AC-21, AC-23 |

## Open questions
- Q-1 Should the INTENT card "Risk areas" chips be hidden or renamed once a PR brief exists? — non-blocking — user — keep both for M5 (user decision Q-7); revisit with a SPEC-07 revision.
- Q-2 How the hermetic e2e stack gets a stored PR brief to click a review focus item end to end (it has no LLM). — non-blocking — для planner — seed a stored brief for the e2e PR or keep the click covered by unit tests plus the deep link e2e.
- Q-3 The verdict banner (AC-31, AC-32) is P3 and may be cut if time runs out. — non-blocking — user — do it last.
