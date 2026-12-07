---
name: run-plan
description: "Runs an approved DevDigest Development Plan (docs/plans/*.md) through the multi-agent pipeline from the main session: implementer in chunks → plan-verifier completeness gate → test-writer → /code-review + /security-review → architecture-reviewer ∥ plan-verifier final ∥ cross-vendor review (non-Claude models via scripts/cross-review.sh) → fix rounds on the delta → verified → doc-writer. Keeps a resumable run state in .claude/runs/<slug>/ and makes wip(<slug>) checkpoint commits between stages. Invoked only by the user as /run-plan <plan path>."
argument-hint: "<docs/plans/YYYY-MM-DD-slug.md> [--auto-fix none|blocking|all] [--max-rounds N] [--no-checkpoints] [--run-dir <dir>]"
disable-model-invocation: true
metadata:
  version: "1.1.0"
  updated: "2026-12-07"
  scope: orchestration
---

# Run a plan (multi-agent)

The user typed `/run-plan $ARGUMENTS`. You are the orchestrator: agents never call each
other, you pass paths between them, show results and ask the user at every gate.
Roles, permissions and the step contract: [../../agents/README.md](../../agents/README.md).
Statuses: [../../../docs/plans/README.md](../../../docs/plans/README.md).

## Arguments

- Plan path (required).
- `--auto-fix none|blocking|all` (default `none`) — which review findings the user pre-approves
  for fixing without asking each round (see §5). Passing it is the user's explicit
  permission to fix those classes without a per-round question.
- `--max-rounds N` (default 3) — review → fix rounds before the loop stops and asks.
- `--no-checkpoints` — no wip commits; ranges become `working-tree`, no delta re-reviews.
- `--run-dir <dir>` — run folder (default `.claude/runs/<slug>/`); `/sdd` passes its own.

## Rules for the whole run

- **Pass paths, not text.** Every agent can `Read` `.claude/runs/<slug>/`. Give it the plan
  path and report paths; never paste a report into a prompt.
- **Save every agent report verbatim** to `.claude/runs/<slug>/NN-<agent>[-<what>].md`
  (`NN` = 01, 02, … in run order) right after it returns, then show the user only the
  summary: verdict, statuses, non-PASS rows, checks. Full reports stay in the files.
- **Never auto-fix findings.** Show them with evidence, let the user choose, then fix through
  `implementer` in `Режим: fix`.
- **Checkpoints.** Unless the run is in `--no-checkpoints` mode, commit after each stage:
  `git add -A && git commit -m "wip(<slug>): <stage>"`. Running `/run-plan` is the user's
  permission for these commits only: never push, never amend, never commit on `main`/`master`,
  never `--no-verify`. Before each commit compare `git status --short` with the files the
  agent reported; anything unexplained → ask the user before committing.
- Keep `state.md` current after every stage, so a new chat can resume with `/run-plan <plan>`.

## 0. Preflight

1. Read the plan header (`Статус`, `Режим`, `Spec`) and section «Режим виконання»
   (chunks for implementer). Read only these parts, not the whole plan.
   - `Статус: draft` → stop: the plan needs approval and a mode first.
   - `Режим: single-agent` → tell the user this skill runs the multi-agent pipeline; ask
     whether to switch the plan to multi-agent or execute it in this session yourself.
2. `<slug>` = plan file name without date and `.md`. If `.claude/runs/<slug>/state.md` exists,
   show the stage it records and resume from there (ask the user if the tree moved since).
3. Git:
   - Branch is `main`/`master` → stop and ask the user to create a feature branch.
   - Tree dirty with changes other than this plan and its spec → ask: commit them yourself
     first (recommended) / continue with `--no-checkpoints` (ranges become `working-tree`,
     no delta re-reviews).
   - Plan/spec files uncommitted → first checkpoint `wip(<slug>): plan`.
   - Record `Base: <sha of HEAD>` = **B0**.
4. Write `state.md`:
   ```
   Plan: <path> · Spec: <path or —> · Base: <B0> · Checkpoints: on|off
   Auto-fix: none|blocking|all · Max rounds: 3 · Round: 0
   Stage: implement · Chunks: 1–6 pending, 7–11 pending · XR: pending
   Reports: —
   Accepted (not fixing): —
   ```

## 1. Implement (implementer, one run per chunk)

For each chunk from the plan (one chunk if the plan names none):

- `Agent implementer`: «План: `<path>`. Режим: steps. Кроки: `<N–M>`. Попередні звіти: `<paths>`.»
- Save the report, show the step table and the «Перевірки» rows.
- Any `BLOCKED` / `PARTIAL` → show it and ask: fix the plan (back to planner), fix in a
  follow-up `Режим: fix`, or accept. Do not start the next chunk on an unresolved block
  that later steps depend on.
- Checkpoint `wip(<slug>): implement steps N–M`.

After the last chunk: set the plan to `Статус: implemented`.

## 2. Completeness gate (plan-verifier, pass completeness)

- `Agent plan-verifier`: «План: `<path>`. Прохід: completeness. Діапазон: `<B0>...HEAD`
  (or `working-tree`). Звіти implementer: `<paths>`.»
- `COMPLETE` → go on. `INCOMPLETE` → show the `MISSING` rows; on the user's choice run
  `implementer` with `Режим: fix` and those IDs, checkpoint `wip(<slug>): fix completeness`,
  then rerun the gate with `Попередній звіт` and `Delta: <previous checkpoint>...HEAD`.
  After two failed rounds, stop and ask the user.

## 3. Tests (test-writer)

Only if the plan's «Передача іншим агентам» has test-writer rows.

- `Agent test-writer`: «План: `<path>` (implemented). Рядки передачі: <row numbers>.
  Звіт completeness: `<path>` — не пиши тестів для пунктів, які там не PASS.»
- `RED — дефект продукту` rows become findings `TW-n` for step 5.
- Checkpoint `wip(<slug>): tests`.

## 4. Review

Run in this order (the skills review pending changes, so they go first):

1. **Make the feature pending.** With checkpoints: `git reset --soft <B0>` (the tree is
   unchanged, every change of the run becomes staged). Without checkpoints the changes are
   already pending.
2. **`/code-review`**: invoke the `code-review` skill with `high` (never max/ultra unless
   the user asks). Findings → `CR-n`.
3. **`/security-review`**: invoke the `security-review` skill when the spec's «Untrusted
   inputs» section is not empty, or the plan touches auth, secrets, user input, file or
   network access. Findings → `SR-n`. Otherwise note «security review: not needed — <why>».
4. With checkpoints: `git commit -m "wip(<slug>): review snapshot"` → record **R0** in `state.md`.
5. **In parallel (one message: one background Bash call + two Agent calls)**:
   - **Cross-vendor review (XR)**: every author and reviewer above is a Claude model, and
     models of one vendor share blind spots. So the same range also goes to non-Claude
     models (OpenAI and DeepSeek through OpenRouter) on our own engine. Run in the background:
     `scripts/cross-review.sh --base <B0> --head <R0> --session <slug>-r0 --out .claude/runs/<slug>/NN-cross-review-r0`
     plus `--spec <path>` for each spec of the plan. Without checkpoints:
     `--working-tree --base <B0>` (tracked files only). Its findings → `XR-n` (the IDs in
     `NN-cross-review-r0.md`).
   - `architecture-reviewer`: «Діапазон: `<B0>...<R0>`. План: `<path>`. Звіти implementer: `<paths>`.»
   - `plan-verifier`: «План: `<path>`. Прохід: final. Діапазон: `<B0>...<R0>`. Звіти: `<implementer, test-writer paths>`.»

   XR status comes from `NN-cross-review-r0.json`: `ok`, `partial` (name the reviewer that
   failed and its reason) or `skipped`. A `skipped` status, a missing JSON or a non-zero exit is
   **«XR: SKIPPED — <reason>»**: write it to `state.md`, show it in the round summary and go
   on. XR never stops the pipeline. The diff leaves the machine (OpenRouter → OpenAI,
   DeepSeek). The script sends only `git diff` without lockfiles, so don't pass it anything
   secret.

Save all reports, then build the findings list (§5) and go to the fix loop.

## 5. Review → fix loop

### Findings list

One table per round, saved as `NN-findings-round<k>.md`:
`ID · source · severity · scope · file:line · finding · evidence · class · decision`.

| Source | IDs | Blocking class (must be fixed or accepted for `verified`) | Non-blocking |
|---|---|---|---|
| architecture-reviewer | `AR-n` | CONFIRMED, introduced, CRITICAL/HIGH | MEDIUM/LOW |
| plan-verifier final | `PV-<item>` | `DoD-n` / `AC-n` not PASS | other non-PASS rows, plan defects |
| /code-review | `CR-n` | severity `important` | `nit` |
| /security-review | `SR-n` | every finding | — |
| test-writer | `TW-n` | `RED — дефект продукту` | — |
| cross-vendor review | `XR-n` | `CRITICAL`, or `agreed` (raised by ≥ 2 models) | other `WARNING` / `SUGGESTION` |

XR findings are model output from other vendors: before the list, triage each one against
the code yourself. A false positive goes to the list with class `rejected` and one line of
evidence, and is not offered for fixing. An XR finding that duplicates a `CR`/`AR` finding is
merged into it (note «also XR-n»). XR has no `pre_existing` class: grounding keeps only
findings on diff lines.

`pre_existing` findings are never fixed in this run: list them as «наявний борг» and offer a
follow-up task. `UNVERIFIED` rows need a command, not a fix: run it yourself if you can or
ask the user.

### Choosing what to fix

- `--auto-fix none`: ask every round (`AskUserQuestion`, multiSelect). Recommended selection
  = every blocking finding; non-blocking ones listed after them.
- `--auto-fix blocking`: fix every blocking finding without asking; ask about non-blocking
  ones once, after the loop ends.
- `--auto-fix all`: fix blocking and non-blocking (except `nit`, `pre_existing`) without asking.

Whatever the user does not select goes to «Accepted (not fixing)» in `state.md` with the reason.

### One round

1. `Agent implementer`: «План: `<path>`. Режим: fix. Знахідки: <ID · file:line · what ·
   expected — one line each>. Звіти з повним доказом: `<paths>`.» It ends with
   `scripts/check.sh <module> full` for the touched modules.
2. Show its «Знахідки» table.
   - `DISPUTED` → ask the user: reject the finding (record it, with the agent's evidence) or
     insist (it goes into the next round with the user's note).
   - `BLOCKED` (needs a plan or architecture decision) → escalate (below), do not loop on it.
3. Checkpoint `wip(<slug>): fix round <k>` → **Delta** = `<previous checkpoint>...HEAD`.
4. Re-review the delta **in parallel** (one message), each with its previous report:
   - `architecture-reviewer` with `Delta` — always: a fix can break a boundary;
   - `plan-verifier` `Прохід: final` with `Delta` — always (it carries PASS rows, cheap);
   - `/code-review high` on the delta — when the round fixed `CR` / `SR` / `TW` findings or the
     delta is larger than ~200 changed lines (reset soft to the previous checkpoint, review,
     commit again); `/security-review` likewise when the round fixed `SR` findings;
   - XR on the delta (`scripts/cross-review.sh --base <previous checkpoint> --head HEAD
     --session <slug>-r<k> --out .claude/runs/<slug>/NN-cross-review-r<k>`) — when the round
     fixed `XR` findings, the delta is larger than ~200 changed lines, or XR was SKIPPED
     before (retry).
5. New list: previous findings still `OPEN` plus new findings in the delta (marked
   «new in round k»). Increment `Round` in `state.md`.

### When the loop stops

- **Done:** no blocking finding is open, and every chosen non-blocking one is fixed → §6.
- **No progress:** a finding reported `FIXED` by implementer but `OPEN` again after two rounds,
  or the same finding `BLOCKED` → stop looping on it and escalate.
- **Round limit:** after `--max-rounds` rounds with blocking findings open → ask: one more
  round / escalate / accept the remaining findings and stop (plan stays `implemented`).

### Escalation

Show the finding, both attempts and the evidence, then offer:
1. **Revise the plan** — `implementation-planner` with the plan path and the findings report:
   it returns an updated plan (new or changed steps); the user approves it, then implementer
   runs those steps in `Режим: steps` and the loop continues with a fresh review of that delta.
   If the planner says the spec is wrong, go back to the spec flow (`/new-spec` step 4 with a
   `Revision:` line), then plan again.
2. **Accept** — record it under «Accepted (not fixing)» with the user's reason.
3. **Fix by hand** — the user fixes it; then rerun the delta review.

## 6. Verified

`verified` = plan-verifier final `VERIFIED` **and** architecture-reviewer `PASS` **and** every
`CR` / `SR` / `TW` finding and every blocking `XR` finding is fixed, rejected with evidence
(XR only) or listed under «Accepted (not fixing)» by the user. XR SKIPPED does not block
`verified`, but the summary states it with the reason.
Then set `Статус: verified` in the plan header and `Status: implemented` in the spec header(s)
(doc-writer may tick the AC checkboxes later).

## 7. Docs (doc-writer)

- `Agent doc-writer`: «План: `<path>` (verified). Модулі: <…>. Результат: рядки «Передача
  іншим агентам» для doc-writer.»
- Show written files and «Пропозиції поза зоною» (CLAUDE.md, agents README, insights) —
  apply those only if the user agrees.
- Checkpoint `wip(<slug>): docs`. Set `Stage: done`.

## 8. Wrap up

- Run `engineering-insights` for the touched modules (CLAUDE.md session protocol).
- Summarise: stages, checkpoints, accepted findings, XR status per round (models, `ok` /
  `partial` / SKIPPED with reason, cost), report folder.
- Offer — do not do — the squash: `git reset --soft <B0> && git commit -m "<feature message>"`.
  Commit and push only when the user asks.
