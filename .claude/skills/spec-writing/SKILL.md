---
name: spec-writing
description: "How to write and check DevDigest feature specs (specs/<module>/M<N>-<feature>.md) for Spec Driven Development: what goes into a spec and what is left to the plan, EARS acceptance criteria (The / WHEN / WHILE / IF…THEN / WHERE + shall, AC-n), requirement quality checklist (ISO/IEC/IEEE 29148), the UI-state / UX / a11y / i18n analysis checklist, and two read-only scripts: lint-spec.mjs (header, sections, EARS, traceability, links, Mermaid, index, implementation-detail leaks, next SPEC-ID) and read-design.mjs (reads the gzip+base64 design bundle `DevDigest Design (standalone).html`). Use when writing, changing, reviewing or linting a spec, or when analysing a design for a spec. Preloaded by the spec-creator agent. Not for plans (implementation-planner) or code."
metadata:
  version: "1.0.0"
  updated: "2026-12-05"
  scope: specs
---

# Spec writing (DevDigest)

Rules, template and index live in [specs/README.md](../../../specs/README.md); the
two-phase process lives in the `spec-creator` agent. This skill holds the craft:
how to analyse, how to phrase, how to check.

## Workflow

1. **Analyse** with [references/analysis-checklist.md](references/analysis-checklist.md):
   UI states, corner cases, module communication, UX, a11y / i18n, untrusted inputs, NFR.
   Read the design with `read-design.mjs` (below), never by grepping the HTML.
2. **Write** requirements in EARS: [references/ears.md](references/ears.md).
   One behaviour per `AC-n`, uppercase trigger, `shall`, `(verify: …)`; terms from
   [specs/GLOSSARY.md](../../../specs/GLOSSARY.md); unbroken traceability and the
   mandatory NFR categories ([references/quality-checklist.md](references/quality-checklist.md)).
3. **Keep it at spec level**: behaviour, workflow / state / sequence diagrams
   (Mermaid, preloaded skill `mermaid-diagram`) and boundary contracts; no files,
   classes, hooks, layers, columns, migrations or libraries — see
   [references/quality-checklist.md](references/quality-checklist.md) § What vs how.
4. **Check** before returning: run the linter and fix every `ERROR`; justify or fix
   each `WARN` (migrated M1–M4 specs still carry `impl-detail` warnings).

## Scripts (read-only, run from the repo root; allowed by the `spec-writer` hook)

```bash
node .claude/skills/spec-writing/scripts/lint-spec.mjs                 # all specs + specs/README.md index
node .claude/skills/spec-writing/scripts/lint-spec.mjs specs/server/M5-x.md
node .claude/skills/spec-writing/scripts/lint-spec.mjs --strict specs/server/M5-x.md   # impl-detail = ERROR (use for new specs)
node .claude/skills/spec-writing/scripts/lint-spec.mjs --next-id       # next free SPEC-NN

node .claude/skills/spec-writing/scripts/read-design.mjs list          # design source files + what each holds
node .claude/skills/spec-writing/scripts/read-design.mjs labels        # artboards on the canvas
node .claude/skills/spec-writing/scripts/read-design.mjs show blast.jsx --lines 1-80
node .claude/skills/spec-writing/scripts/read-design.mjs grep Resync   # search all design sources
```

`lint-spec.mjs` checks: path and file name; header lines 1–5 (`Spec ID`, `Status`,
`Supersedes`, `Milestone · Related · Design`) and optional line 6 `Revision:`; exact
section order; `AC-n` sequential; EARS trigger and `shall`, `IF` needs `THEN`;
`(verify: …)` on every AC and NFR; vague words and compound AC (warn); every `US-n` → AC,
every `EC-n` → AC or NG; goals without stories and orphan AC; NFR format, categories and
mandatory coverage; dangling `AC-n`; broken relative links; Mermaid diagram type;
duplicate SPEC-IDs and unknown `Supersedes`; index lists each spec once, under its
`### <module>`, with its ID; implementation markers outside `### Reference`, code fences
and Open questions. Rules for new specs (verify, traceability, NFR coverage,
implementation markers) warn by default and are errors with `--strict`, so migrated
M1–M4 specs show them as a backlog without failing.

Design mock data (`data.jsx`, `data2.jsx`) shows which fields the design assumes:
compare them with `@devdigest/shared` contracts. A conflict is a proposal for the
user, not a requirement.
