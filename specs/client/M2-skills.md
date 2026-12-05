# Spec: Skills in the product (client)
Spec ID: SPEC-05
Status: implemented
Supersedes: —
Milestone: M2 · Related: SPEC-04 ([specs/server/M2-skills.md](../server/M2-skills.md)) · Design: `screen_skills.jsx` (Skills Lab)

## Problem and user
A workspace user needs to create, edit, import, enable and link reusable review
skills without editing each agent's prompt.

## Goals / Non-goals
**Goals**
- G-1 Sidebar `Skills` item (Sparkles) next to Agents.
- G-2 `/skills` grid, `/skills/new` and `/skills/[id]` editor, import modal.
- G-3 Agent editor Skills tab and the skills block in the run trace drawer.

**Non-goals**
- NG-1 Import from URL, community search, the Eval panel.
- NG-2 Drag-and-drop reorder.

## User stories
- US-1 As a user, I want a list of skills I can search and toggle, so that I control what is active. (→ AC-1, AC-2)
- US-2 As a user, I want an editor with preview, versions and stats, so that I can tune a skill. (→ AC-3, AC-4)
- US-3 As a user, I want to import a file and review it before saving, so that nothing unvetted enters the prompt. (→ AC-5, AC-6)
- US-4 As a user, I want to link and order skills per agent, so that I control the prompt. (→ AC-7)

## Acceptance criteria (EARS)
- [ ] AC-1 The `/skills` page shall render a grid of skill cards (name, type badge, source, description, enabled toggle) with search and an `Add skill` dropdown (*Create from scratch* / *Import file or archive*); a card click shall open a preview drawer (meta + rendered markdown, Edit, Delete).
- [ ] AC-2 WHEN the user toggles a card, the client shall call `PUT /skills/:id {enabled}`.
- [ ] AC-3 The editor (`/skills/new`, `/skills/[id]`) shall use the agent-editor layout (skills sidebar with search, Add skill, toggle, delete, "needs vetting") and tabs in `?tab=`: **Config** (name, directive description, type, enabled, markdown body, sticky Save with unsaved/version status), **Preview** (rendered markdown, the exact prompt block and its tokens), **Versions** (history, line diff vs previous, restore body as a new version), **Stats** (prompt tokens, linking agents with prompt position, runs that included it → trace).
- [ ] AC-4 WHEN the user saves, the editor shall validate required fields and save via create or update.
- [ ] AC-5 WHEN the user picks a `.md` or `.zip` in the import modal, the client shall show the server preview with editable name / description / type, the body preview, the used/skipped file list and a trust warning.
- [ ] AC-6 The import modal shall `POST /skills` only after the user confirms *Save skill* (saved disabled); on Cancel nothing shall be stored.
- [ ] AC-7 The agent editor `?tab=skills` shall list all workspace skills with a checkbox (= linked), up/down ordering for linked ones, the hint "earlier skills appear earlier in the prompt" and a mark on globally disabled skills, and shall save through `POST /agents/:id/skills {skill_ids}`.
- [ ] AC-8 WHEN a trace has a skills block, the run trace drawer shall show the skill names and token count.

## Edge cases
- EC-1 Import cancelled → nothing stored (→ AC-6).
- EC-2 Archive with skipped files → listed with reasons (→ AC-5).
- EC-3 Globally disabled skill linked to an agent → marked in the Skills tab (→ AC-7).
- EC-4 Unsaved changes in Config → status shown (→ AC-3).

## Non-functional requirements
- NFR-1 i18n — Copy in `messages/en/skills.json`.
- NFR-2 architecture — Data via `src/lib/hooks/skills.ts` (`skillsKeys`) and agent links in `src/lib/hooks/agents.ts` (`agentSkillsKeys`).

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Skills, versions, stats | server `/skills*` routes (SPEC-04) | server | — |
| Import preview | `POST /skills/import/preview` | server parser | persists nothing |
| Agent links | `GET/POST /agents/:id/skills` | server | order = prompt order |
| Trace skills block | `GET /runs/:id/trace` → `prompt_assembly.skill_names`, `skills_tokens` | server | — |

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Imported skill content | Third-party text that becomes prompt instructions | Preview before save, trust warning, saved disabled | AC-5, AC-6 |

## Open questions
—
