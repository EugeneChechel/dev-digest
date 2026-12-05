# Spec: Skills in the product (server)
Spec ID: SPEC-04
Status: implemented
Supersedes: —
Milestone: M2 · Related: SPEC-05 ([specs/client/M2-skills.md](../client/M2-skills.md)) · Design: `screen_skills.jsx` (Skills Lab)

## Problem and user
Review instructions live inside each agent's prompt, so the same rule is copied
across agents and drifts. A **skill** is a reusable, text-only block of review
instructions (name + directive description + markdown body). One skill can be
linked to many agents, and editing it once changes every agent that uses it.
Skills never run code or call tools: the product only reads their text into the
prompt.

## Goals / Non-goals
**Goals**
- G-1 Skills CRUD with versioning and an import preview (`.md` and `.zip`).
- G-2 Linked, enabled skills go into the review prompt in link order, with log and trace.
- G-3 Seed: a Test Quality Reviewer agent with 3 linked skills, plus a 4th skill as an import fixture (`docs/skill-examples/flaky-test-patterns/`).

**Non-goals**
- NG-1 Import from URL, community search, a skill evals panel.
- NG-2 Version diff / restore UI on the server side.
- NG-3 A per-agent enable flag separate from linking.
- NG-4 A `pr-self-review` skill.

## User stories
- US-1 As a workspace user, I want to create and edit a skill once and link it to several agents, so that rules stay consistent. (→ AC-1 – AC-4)
- US-2 As a workspace user, I want to preview an imported file before saving, so that I know what will enter the prompt. (→ AC-5 – AC-9)
- US-3 As a reviewer, I want to see which skills a run used and their token cost, so that I can debug prompts. (→ AC-10, AC-11)

## Acceptance criteria (EARS)
- [ ] AC-1 The API shall serve `GET /skills` (workspace skills, name asc), `GET /skills/:id`, `POST /skills` (→ 201, `source` defaults to `manual`), `PUT /skills/:id`, `DELETE /skills/:id` (links and versions cascade) and `GET /skills/:id/versions` (newest first).
- [ ] AC-2 WHEN `PUT /skills/:id` changes name, description, type or body, the API shall bump `version` and write a `skill_versions` snapshot in one transaction.
- [ ] AC-3 WHEN `PUT /skills/:id` changes only `enabled`, the API shall not bump `version`.
- [ ] AC-4 IF a skill id belongs to another workspace, THEN the API shall return 404.
- [ ] AC-5 WHEN a client calls `POST /skills/import/preview` with `{ filename, content_base64 }`, the API shall parse the upload, persist nothing and return a `SkillImportPreview` (body limit 2 MB).
- [ ] AC-6 WHEN the upload is `.md`, the importer shall read optional frontmatter (`name`, `description`, `type` or `metadata.type`) and the body; IF the name is missing, THEN it shall use the first `# heading`, then the filename.
- [ ] AC-7 WHEN the upload is `.zip`, the importer shall read it in memory (never written to disk), take the shallowest folder containing `SKILL.md` as the root, use `SKILL.md` and `references/**/*.md` (appended as sorted `## Reference: <path>` sections), and list every other file (scripts, binaries, assets, nested archives) as `skipped` with a reason, never read or executed.
- [ ] AC-8 IF an archive exceeds the limits in Reference table 1 or has no `SKILL.md`, THEN the API shall return `AppError` 422 `skill_import_invalid`.
- [ ] AC-9 IF the frontmatter `type` is not a valid `SkillType`, THEN the importer shall use `custom`.
- [ ] AC-10 WHEN a review run starts, the run executor shall render each enabled linked skill as `### <name>\n_<description>_\n\n<body>` in link order into the `## Skills / rules` section, log `Loaded N skill(s) (T tokens): a, b`, and record `skills`, `skill_names`, `skill_ids` and `skills_tokens` in the trace's `prompt_assembly`.
- [ ] AC-11 IF a skill is globally disabled or not linked, THEN the run executor shall leave no prompt block and no log line for it.
- [ ] AC-12 WHEN a client calls `GET /skills/:id/stats`, the API shall return `SkillStats`: the rendered prompt block with tokens, the linking agents in order, and run usage (by `skill_ids`, name fallback for older traces).
- [ ] AC-13 WHEN the seed runs, it shall create the Test Quality Reviewer with 3 linked skills, idempotently.
- [ ] AC-14 WHEN an import is saved (plain `POST /skills` after the user confirms), the API shall store it with `source: imported_file` and `enabled: false` by default.

### Reference
Table 1 — import limits: archive ≤ 1 MB, ≤ 200 entries, ≤ 2 MB uncompressed, body ≤ 100 KB.

## Edge cases
- EC-1 Content edit vs toggle → only content bumps the version (→ AC-2, AC-3).
- EC-2 Another workspace's skill → 404 (→ AC-4).
- EC-3 `.md` without frontmatter name → heading, then filename (→ AC-6).
- EC-4 Archive with `SKILL.md` in a nested folder → shallowest one is the root (→ AC-7).
- EC-5 Archive with scripts or nested archives → listed as skipped, never executed (→ AC-7).
- EC-6 Oversize archive or no `SKILL.md` → 422 (→ AC-8).
- EC-7 Unknown `type` → `custom` (→ AC-9).
- EC-8 Trace older than `skill_ids` → stats fall back to names (→ AC-12).

## Non-functional requirements
- NFR-1 security — Uploads are parsed in memory with fflate and never written to disk or executed (→ AC-7).
- NFR-2 testing — Hermetic; the import fixture exercises the import path end to end.

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Skills | `skills` (workspace-scoped; `enabled` = global switch; `version`), `skill_versions`, `agent_skills` (`agent_id`, `skill_id`, `order`) | server DB | existing tables, no migration; `skills.source` gains `imported_file` (drizzle text enum) |
| Agent links | existing `GET/POST /agents/:id/skills` (link = enabled for that agent; order = prompt order) | agents module | reused unchanged |
| Uploaded file | client import modal → `POST /skills/import/preview` | the user | see Untrusted inputs |

Contracts in `@devdigest/shared` (both copies): `SkillSource += imported_file`,
`Skill += created_at`, `SkillInput`, `SkillPatch`, `SkillVersion`,
`SkillImportRequest`, `SkillImportPreview { name, description, type, body,
source_kind: 'markdown'|'archive', files: [{ path, status: 'used'|'skipped', reason }],
warnings }`, `PromptAssembly += skill_names, skill_ids, skills_tokens`,
`SkillStats`, `SkillAgentUse`, `SkillRunUse`. The onion module is
`src/modules/skills/`; import rules are pure in `modules/skills/domain/skill-import.ts`;
`reviews/run-executor` loads linked skills and passes them to reviewer-core.

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Uploaded `.md` / `.zip` | Third-party content | Size and entry limits, in-memory parse, only markdown used, nothing executed, preview before save | AC-5 – AC-8 |
| Skill text in the prompt | Becomes model instructions | Skills are trusted instructions, **not** delimiter-wrapped data; trust is handled in UX: preview warning, `Imported` badge, imports start disabled | AC-14 |

## Open questions
—
