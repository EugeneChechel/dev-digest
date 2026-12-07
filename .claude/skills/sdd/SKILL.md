---
name: sdd
description: "Runs DevDigest Spec Driven Development end to end from the main session: intake (requirements prompt, existing specs, designs) → spec (/new-spec flow) → implementation plan (implementation-planner) → execution (/run-plan flow: implementer chunks, completeness gate, tests, code/security/architecture review + cross-vendor review by non-Claude models, review → fix rounds) → verified → docs. Resumable from .claude/runs/<slug>/sdd.md. Invoked only by the user as /sdd."
argument-hint: "[requirements text] [--spec <path>]… [--design <path|artboard>]… [--plan <path>] [--auto-fix none|blocking|all] [--max-rounds N] [--no-checkpoints] [--resume <slug>]"
disable-model-invocation: true
metadata:
  version: "1.1.0"
  updated: "2026-12-07"
  scope: orchestration
---

# Spec Driven Development, end to end

The user typed `/sdd $ARGUMENTS`. You orchestrate the whole pipeline. You do not write the spec,
the plan or the code yourself: agents do, you pass paths between them, keep the state and stop
at the user's gates. The two phase skills are the source of truth for their parts — **read and
follow** them when you reach them (they are user-only skills, so read the file; do not try to
invoke them):

- spec phase → [../new-spec/SKILL.md](../new-spec/SKILL.md)
- execution phase → [../run-plan/SKILL.md](../run-plan/SKILL.md)

## Pipeline and gates

```
intake ─► SPEC ─────────────────► PLAN ─────────────────► EXECUTE ──────────────────────────► DOCS
          analysis → research     planner → clarify        implementer × chunks
          → questions (G1)        → plan draft             → completeness gate
          → write → lint          → approval + mode (G3)   → test-writer
          → approval (G2)                                  → code/security review
               ▲                        ▲                  → arch ∥ verifier final ∥ XR (non-Claude)
               │ spec defect            │ plan revision    → findings (G4) → fix → delta review ⟲
               └────────────────────────┴──────────────── escalation (G5)
                                                           → verified → doc-writer → squash? (G6)
```

User gates: **G1** answers to the spec questions · **G2** spec approval · **G3** plan approval
and execution mode · **G4** which review findings to fix (skipped for classes covered by
`--auto-fix`) · **G5** escalations (no progress, round limit, blocked fix, disputed finding) ·
**G6** final squash / commit. Nothing else stops the run.

## Arguments

| Argument | Meaning |
|---|---|
| free text | requirements: what to build, constraints, priorities. Long text → saved as `00-requirements.md` |
| `--spec <path>` (repeatable) | existing spec(s) of the feature |
| `--design <path\|artboard>` (repeatable) | designs: repo file, artboard/file in `DevDigest Design (standalone).html`, or a file outside the repo (copied to `docs/design/<slug>/`). URLs → ask for an export |
| `--plan <path>` | an existing plan: skip to its status |
| `--auto-fix none\|blocking\|all` | default `none`; passed to the review → fix loop (run-plan §5) |
| `--max-rounds N` | default 3; review → fix rounds before the loop asks |
| `--no-checkpoints` | no wip commits (passed to run-plan) |
| `--resume <slug>` | continue from `.claude/runs/<slug>/sdd.md` |

Paths may also appear inside the free text (e.g. `specs/server/M5-x.md`): treat them the same.
If the arguments are empty, ask what to build.

## 0. Intake

1. `<slug>`: from `--resume`, or from the plan / spec file name, or a short kebab-case name of
   the feature. Run folder: `.claude/runs/<slug>/` (all phases share it).
2. `--resume` or an existing `sdd.md` → read it, show the phase and the last result, continue.
3. Copy designs that live outside the repo into `docs/design/<slug>/`. Save the inputs as
   `00-inputs.md`: requirements (verbatim), spec paths with their `Status:`, design paths,
   flags.
4. Choose the entry phase:

   | Input | Entry |
   |---|---|
   | `--plan`, status `approved` / `implemented` | EXECUTE (run-plan resumes by status) |
   | `--plan`, status `draft` | PLAN, step 3 (approval) |
   | every spec `approved`, no new requirements | PLAN |
   | approved spec(s) **and** requirements text | classify the text: only *how* (tech choices, order, scope cuts inside the spec) → PLAN with it as extra input; new or changed *behaviour* → SPEC as a revision of that spec. Unsure → ask |
   | a `draft` spec | SPEC, on that spec |
   | no spec | SPEC, new |

5. Write `sdd.md`:
   ```
   Slug: <slug> · Phase: spec|plan|execute|docs|done · Started: <date>
   Inputs: 00-inputs.md · Specs: <paths + status> · Plan: <path or —>
   Flags: auto-fix=<…> max-rounds=<…> checkpoints=<on|off>
   Gates passed: —
   ```
   Update it after every phase and gate.

## 1. SPEC

Follow `new-spec` with: the requirements (or `00-inputs.md`), `--spec` paths, `--design`
inputs, `--run-dir .claude/runs/<slug>/`. It covers G1 (questions) and G2 (approval).
Feature in several modules → one spec per module with mutual `Related:`, all approved
together. Record the approved spec paths in `sdd.md`.

## 2. PLAN

1. `Agent implementation-planner`: «Spec: `<approved paths>`. Додаткові вимоги щодо «як»:
   `<00-inputs.md or —>`. Дизайни: `<paths>`. Звіти researcher: `<paths or —>`.»
   Save as `NN-planner.md`.
2. The planner returned:
   - **«Потрібні уточнення»** → ask the user (`AskUserQuestion`, recommended option first),
     save `NN-plan-answers.md`, rerun the planner with that path. Questions marked
     `потрібен researcher` → run `researcher` first (independent ones in parallel).
   - **Spec defects** («оновити spec через spec-creator») → back to SPEC as a revision
     (header line 6 `Revision:`), then plan again.
   - **A plan** → save it as `docs/plans/<YYYY-MM-DD>-<slug>.md` (`Статус: draft`, `Режим: ?`).
3. **G3.** Show: requirement analysis (problems only), recommendations `P-n` that need a
   decision, risks, chunks, step count, recommended mode. Ask in one `AskUserQuestion`:
   approve with multi-agent / approve with single-agent / request changes (+ which `P-n` to
   apply). Changes → rerun the planner with the feedback. Approved → set `Статус: approved`
   and `Режим: <mode>`.
4. Long session? Suggest the user continue in a fresh chat: `/sdd --resume <slug>`
   (everything needed is in the run folder). Do not insist.

## 3. EXECUTE

- **multi-agent** → follow `run-plan` with the plan path, `--run-dir .claude/runs/<slug>/`
  and the `--auto-fix`, `--max-rounds`, `--no-checkpoints` flags. It covers implementation,
  the completeness gate, tests, review, the review → fix loop (G4, G5), `verified` and docs.
- **single-agent** → execute the plan steps yourself (same step types and checks:
  `scripts/check.sh <module> fast` after a step, `full` at the end), then the «Передача іншим
  агентам» rows. Then ask once: run the review stage (run-plan §4–§6, recommended; it
  includes the cross-vendor XR stage) or stop at `implemented`.

## 4. DOCS and wrap-up

Run-plan §7–§8 (doc-writer, engineering-insights, squash offer — G6). Then set
`Phase: done` and summarise for the user:

- spec(s) and plan with final statuses;
- rounds of review → fix and what each fixed;
- cross-vendor review (XR): models and status per round (`ok` / `partial` / SKIPPED with
  reason), blocking XR findings and how each was closed;
- accepted findings with reasons, pre-existing debt found, follow-up tasks;
- run folder path and checkpoint commits.
