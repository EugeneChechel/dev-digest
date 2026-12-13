# ADR 0005: Eval runs read a frozen snapshot, not live cases or agent rows

**Status:** accepted · **Date:** 2026-12-13 · **Scope:** `server/` (`src/modules/evals/`, `src/db/schema/eval.ts`, migrations `0016`/`0017`, `src/platform/eval-sources.ts`), `src/vendor/shared/contracts/eval.ts` (both copies)

## Context

An eval run answers "did this agent change make the reviewer better or worse?". Two runs are comparable only if each one is a record of exactly what it ran: the cases, the diffs, the prompt, the model and the skills. Live rows change underneath a run: a user edits or deletes a case, edits the agent, or the PR head moves. A run takes minutes and scores cases one after another, so a live read would mix states. The scoring must also be reproducible, so it cannot call a model.

## Decision

1. **Copy at creation, read only the copy.** `EvalsService.startRun` writes, in one `uow.run`, the run row with an `EvalRunConfig` (`agent_version`, provider, model, system prompt, strategy, enabled skills with their bodies) and one `eval_run_results` row per case holding `case_snapshot` (name, `input_diff`, PR title and body, `head_sha`, expectations). `EvalRunner` never reads `eval_cases`, the agent or repo-intel.
2. **One lock orders writers.** Every case write and `startRun` first lock the agent's `eval_sets` row (`lockSet`, `FOR UPDATE`). It also holds `dataset_version`, which every case create, edit or delete increments. A run therefore sees one consistent version and stores it with a `snapshot_hash` (SHA-256 of the canonical JSON of the cases, `domain/snapshot.ts`). Two runs with the same hash used the same dataset (`same_dataset` in compare).
3. **Results outlive cases.** `eval_run_results.case_id` has no foreign key (`schema/eval.ts`), and the case copy is in `case_snapshot`. Deleting a case does not change a past run. Deleting the agent still removes its runs and results (`eval_runs.agent_id` cascades). `eval_cases.source_finding_id` is `ON DELETE SET NULL`.
4. **Races end in a constraint, not a check.** `eval_cases_source_finding_uq` (one case per finding) and the partial unique index `eval_runs_active_agent_uq` (one `queued` or `running` run per agent) decide parallel requests. The repository uses `ON CONFLICT DO NOTHING` and reads the winner afterwards, because a caught `23505` aborts the transaction.
5. **The case input is the diff the user saw.** The draft carries `input_sha256`. `createCase` rebuilds the input on the server and answers 409 `eval_case_head_changed` when the head SHA or the hash differs. Git's C-quoted paths are decoded (`domain/draft.ts`), so the stored input and the expectation path agree.
6. **Scoring is mechanical and pure** (`domain/scoring.ts`): no model, no network. The runner uses `reviewPullRequest` from `reviewer-core` with the stored config; the PR body is passed only through the engine's description channel.
7. **A run always closes.** Each case has a 300 s cap and an `AbortSignal` (`runner.ts`). An error or timeout makes one case `errored`, not the run. If `finish` fails, `markRunFailed` runs one plain `UPDATE`, retried once. On boot `reapInterrupted` fails runs left active by a dead process with `eval_run_interrupted`.
8. **Template tables replaced.** Migration `0016` drops the empty template `eval_cases` and `eval_runs`; `0017` creates the four M6 tables. They are two migrations because `drizzle-kit generate` asks an interactive "created or renamed?" question when one migration both drops and creates tables with the same name.

## Consequences

- A run row is large: it holds up to 50 cases of up to 200 KB each (10 MB at most) plus the config and skill bodies. This is the cost of reproducibility. A run is never edited, and old runs are not pruned.
- A snapshot does not follow a changed agent. To measure a change, start a new run. The dashboard's `stale` flag (agent version, dataset version or skill versions differ from the newest `done` run) tells the user when to do so.
- The case diff is stored once per case and copied into every run, so the same text is repeated per run.
- `case_id` without a foreign key means a `case_id` in a result can point to a case that no longer exists. Compare matches cases by that id.
- One instance's clock is used for timestamps, and the reaper assumes one API process, as for the onboarding job (ADR 0004).
- Tests: `test/eval-domain.test.ts`, `test/eval-scoring.test.ts`, `test/eval-service.test.ts`, `test/eval-sensitivity.test.ts`, `test/eval-contract-parity.test.ts`, `test/eval.it.test.ts`. The one command is `pnpm verify:l06`.

## Follow-up

Known debt, not solved here (see the follow-up list of the plan run):

- `CompletionRequest` has no `signal`, so after a case timeout only `completeStructured` is cancelled; a `complete` call in flight is not.
- The specs still describe `input_sha256` and the path decoding as new behaviour (a spec revision is planned).
- Cases run sequentially; parallel cases are out of scope for the first version.
