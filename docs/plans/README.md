# Development Plans

Implementation plans produced by the `implementation-planner` agent and executed
by the `implementer` agent (multi-agent mode) or by the main session itself
(single-agent mode) (see [../../.claude/agents/README.md](../../.claude/agents/README.md)).

A **spec** (`specs/<module>/M<N>-<feature>.md`) says *what* a feature must do and
its acceptance criteria. A **plan** here says *how* to build it: steps, files,
skills, checks. One plan may cover several modules; it links the spec(s) it implements.

## Naming

`docs/plans/<YYYY-MM-DD>-<slug>.md`, e.g. `2026-11-29-intent-layer.md`.
The date is when the plan was first drafted. One plan per task. A changed plan is
updated in place, not copied.

## Status lifecycle

The status lives in the plan's header line (`Статус: …`).

| Status | Set by | Meaning |
|---|---|---|
| `draft` | implementation-planner (always) | Proposed, not yet agreed; header has `Режим: ?` |
| `approved` | main session, after the user agrees and picks the execution mode | implementer (multi-agent) or the main session (single-agent) may execute it |
| `implemented` | main session, after an implementer report with no `BLOCKED` steps (and a test-writer report, if the plan hands off tests) | Code is in the tree |
| `verified` | main session, after `plan-verifier` (`Прохід: final`) returns `VERIFIED` **and** `architecture-reviewer` returns `PASS` **and** every `/code-review` / `/security-review` / test-writer RED finding and every blocking cross-vendor (`XR`, `scripts/cross-review.sh`) finding is fixed or accepted by the user (XR SKIPPED does not block) | Every DoD item and spec AC is `PASS` with evidence; no confirmed introduced CRITICAL/HIGH finding; no open bug the user did not accept |

`implementer` refuses to run a plan that isn't `approved` and never edits the status.
Reviewers never edit the plan or its status. Their findings are shown to the user first;
fixes go back through `implementer` in `Режим: fix`, and reviewers recheck only the delta.

In `multi-agent` mode the user runs the plan with `/run-plan <plan path>`
([skill](../../.claude/skills/run-plan/SKILL.md)): it splits the steps into the chunks named
in the plan's «Режим виконання» section, gates on `plan-verifier` `Прохід: completeness`
before tests and reviews, keeps reports and a resumable state in `.claude/runs/<slug>/`
(git-ignored) and makes `wip(<slug>)` checkpoint commits between stages.

## Who writes what

- **implementation-planner** returns the plan as text; it is read-only. It plans
  from an `approved` spec or, for a technical change without new behaviour, from the
  task's requirements. It never writes, drafts or plans specs: a feature without an
  approved spec gets «Потрібні уточнення» back, recommending `spec-creator`. It
  reviews the requirements first (questions, recommendations) and recommends an
  execution mode.
- **main session** saves the plan here, shows it to the user, asks which execution
  mode to use (`multi-agent` / `single-agent`), and sets the status and `Режим`.
  In `single-agent` mode it executes the steps and the «Передача іншим агентам» rows
  itself; reviewers run only if the user asks.
- **implementer** writes code and reports per step. It does not write new tests or docs. The plan hands those to
  `test-writer` and `doc-writer` in its "Передача іншим агентам" section.
- **test-writer** writes only test files and reports requirement → test → evidence.
- **plan-verifier** runs twice: `completeness` right after implementer (steps, DoD,
  contracts), `final` after test-writer (full matrix with spec AC).
- **architecture-reviewer / plan-verifier final** are read-only, run in parallel on the same
  diff range, after `/code-review` (and `/security-review` when needed), and return their
  reports as text.
- **cross-vendor review (XR)** is not an agent but `scripts/cross-review.sh`: the same range
  reviewed by non-Claude models (OpenAI, DeepSeek via OpenRouter) on `reviewer-core`, run in
  the background next to them. Same-vendor models share blind spots; XR covers them.
- **doc-writer** runs on a `verified` plan, updates module docs, may tick spec AC and set
  the spec `Status:`, and never edits plans.

Plans are committed with the feature branch, so reviewers can check the code
against them.

## Briefs for agents

`node scripts/plan-slice.mjs <plan> --steps 1-6 --out <file>` cuts the plan and its specs down to
one chunk: contracts, the chosen steps, and the text of every AC / NFR / EC they name. Give an
`implementer` the brief instead of the plan; it fails if a step or a criterion does not exist.
