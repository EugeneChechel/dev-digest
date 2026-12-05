# Design

Design inputs for feature specs. The `spec-creator` agent reads this folder and the
root bundle `DevDigest Design (standalone).html` during spec analysis.

## The bundle

`DevDigest Design (standalone).html` is the full product design canvas. Each screen
is a JSX source compressed inside the HTML, so grep and plain reads find nothing.
Read it with the `spec-writing` skill script, from the repo root:

```bash
node .claude/skills/spec-writing/scripts/read-design.mjs labels              # artboards
node .claude/skills/spec-writing/scripts/read-design.mjs list                # source files
node .claude/skills/spec-writing/scripts/read-design.mjs show blast.jsx      # one screen
node .claude/skills/spec-writing/scripts/read-design.mjs grep Resync         # search
```

`data.jsx` and `data2.jsx` hold the mock data the design assumes.

## Per-feature material

Put anything that is not in the bundle in one folder per feature:

```text
docs/design/<M<N>-feature>/
  README.md        what each file shows, the source (Figma link, export date), open design questions
  <screen>-<state>.png   one image per screen and state: ideal, empty, loading, error, degraded…
  notes.md         decisions from design reviews (optional)
```

- Name the folder like the spec file (`M5-agent-performance/` for `specs/client/M5-agent-performance.md`)
  and reference it in the spec header: `Design: docs/design/M5-agent-performance/`.
- One state per image; name the state in the file name.
- Keep images small (PNG or WebP, ≤ 1 MB each). No secrets or real customer data in screenshots.
- The design is intent, not fact: a conflict with code or contracts becomes a proposal
  in the spec analysis, not a requirement.
