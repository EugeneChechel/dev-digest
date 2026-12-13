# unit-testing evals

Each case asks an agent to write one Vitest file for a small fixture module and compares a run with the skill against a run without it.

| Path | What |
|---|---|
| `evals.json` | Cases (`prompt`, `fixture`, `test_file`, `expectations`) and the `harness` prompt templates |
| `files/<case>/` | Fixture sources, without hinting comments. They are placed virtually at `server/src/modules/_eval/` |
| `prepare.mjs` | Builds an iteration folder and writes `prompts.json`, one executor prompt per run |
| `grade.mjs` | Writes `grading.json` for each run. It grades every criterion with code: static checks on the test source, the test run inside `server/` (`tests_pass`), and mutation checks (`kills_mutants`: the test must go red on each broken copy of the fixture). `manual.json` (LLM judge) is only a fallback for future criteria that code can't decide |

## Run an iteration

```sh
node .claude/skills/unit-testing/evals/prepare.mjs .claude/skills/unit-testing-workspace/iteration-N [--ids 1,3] [--runs 3]
# give each prompts.json entry to a subagent; save {total_tokens, duration_ms, total_duration_seconds} to <run>/timing.json
node .claude/skills/unit-testing/evals/grade.mjs .claude/skills/unit-testing-workspace/iteration-N   # --no-run skips tests_pass
python3 -m scripts.aggregate_benchmark <iteration-dir> --skill-name unit-testing                   # from the skill-creator plugin dir
```

## Add a case

1. Put the fixture in `files/<case>/<module>.ts`. Give it no comments that hint at what to test.
2. Add an entry to `evals.json` and give every expectation a `check`:
   - a static check from `CHECKS` in `grade.mjs`, or a new one written there;
   - `kills_mutants` with `mutants: [{ label, find, replace }]` for "does the test cover behaviour X". `find` must occur exactly once in the fixture.

   Leave out `check` only when code can't decide the criterion; it then goes to `manual.json`.

`grade.mjs` creates `server/src/modules/_eval/` and `server/test/_eval/` itself and deletes them after the run. If either folder already exists, it refuses to run.
