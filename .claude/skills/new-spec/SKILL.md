---
name: new-spec
description: "Creates a DevDigest feature spec from the main session: spec-creator analysis → researcher requests in parallel → the user's answers → spec-creator write → lint → approval. Keeps every report in .claude/runs/spec-<slug>/ and passes paths, not text. Invoked only by the user as /new-spec <feature description>."
argument-hint: "<feature description> [--spec <path>] [--design <path|artboard>]… [--run-dir <dir>]"
disable-model-invocation: true
metadata:
  version: "1.0.0"
  updated: "2026-12-05"
  scope: orchestration
---

# New spec

The user typed `/new-spec $ARGUMENTS`. You orchestrate `spec-creator` and `researcher`;
they never call each other. Spec rules: [../../../specs/README.md](../../../specs/README.md);
the agent: [../../agents/spec-creator.md](../../agents/spec-creator.md).

`<slug>` = short kebab-case name of the feature. Save every agent report verbatim to the run
folder — `--run-dir` if given (`/sdd` passes its own), else `.claude/runs/spec-<slug>/` — as
`NN-<agent>.md` right after it returns, and pass those **paths** to the next agent (all agents
can `Read` them). Show the user summaries, not whole reports.

Inputs:
- the feature description / requirements (free text of the arguments; if long, save it as
  `00-requirements.md` and pass the path);
- `--spec <path>` — an existing spec to change (a `draft` is edited in place; an `approved`
  one is set back to `draft` with header line 6 `Revision: R<n> · YYYY-MM-DD · <reason>` first,
  or superseded by a new spec if the decision changes — ask the user which);
- `--design <…>` — designs. Accepted: a file in the repo (image, HTML, notes), an artboard or
  file name in `DevDigest Design (standalone).html`, or a file outside the repo — copy that one
  into `docs/design/<slug>/` first (agents read only the repo; specs link it relatively).
  A URL (Figma etc.) cannot be read by the agents: ask the user for an export.

## 1. Analysis

`Agent spec-creator`: «Фаза: analysis. Фіча: <description or path to 00-requirements.md>.
Milestone / модулі: <if known>. Дизайни: <paths / artboards>.»
For a change to an existing spec, add its path (and the planner findings, if any).

Save as `01-spec-analysis.md`.

## 2. Research (only if the analysis has `R-n` requests)

Launch one `researcher` per `R-n`. Requests marked `паралельно` go in **one message**
(parallel Agent calls); `після R-k` waits for R-k. Pass the request text as written in the
analysis (it is self-contained). Save each as `NN-researcher-R<n>.md`.

If a report changes a question's options, update them before asking the user.

## 3. Questions to the user

- Ask the blocking `Q-n` first with `AskUserQuestion`: one question per `Q-n`, up to four per
  call, the analysis' recommended option first with «(Recommended)», a one-line why in
  each option. More than four → several calls.
- Non-blocking `Q-n` and the `P-n` proposals: one multiSelect «Accept these recommendations?»
  listing each by ID; whatever is not selected, ask about in plain text.
- Record the answers as `NN-answers.md`: `Q-n → decision (reason)`, `P-n → accepted / rejected`.

## 4. Write

`Agent spec-creator`: «Фаза: write. Аналіз: `<path>`. Відповіді: `<path>`. Звіти researcher:
`<paths>`.» (for a revision also the spec path).

Save as `NN-spec-write.md`. Then run the linter yourself and show its output as evidence:

```bash
node .claude/skills/spec-writing/scripts/lint-spec.mjs --strict specs/<module>/M<N>-<feature>.md
```

Show the user: spec path(s), lint result, the traceability matrix and the self-check from
the Spec Report, and the open questions left in the spec.

## 5. Approval

Ask: approve / request changes.

- Changes → run step 4 again with the feedback as an extra answers file (the spec is still
  `draft`, spec-creator may edit it).
- Approve → change the header line `Status: draft` to `Status: approved` in each spec of the
  feature (you, not the agent).

## 6. Next

Offer to run `implementation-planner` with the approved spec path(s). After the plan is
saved and approved with `Режим: multi-agent`, the user runs `/run-plan <plan path>`.
