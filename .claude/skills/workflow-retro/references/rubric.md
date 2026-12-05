# Retro rubric

Score each dimension 1–5. Every score has one line of evidence (a number, a report quote, a
file). Write `n/a` when the run gives no evidence.

| Dimension | 5 looks like | 1 looks like | Signals |
|---|---|---|---|
| **Outcome** | Goal met, every gate passed, lint/checks green | Goal not met or left half-done | final statuses, verifier verdict, lint output |
| **First-pass quality** | No fix rounds, verifier PASS first time | Several fix rounds, the same gap reopened | number of `Режим: fix` runs, PARTIAL/MISSING rows, findings per round |
| **Cost efficiency** | Tokens fit the size of the result, cache hit ≥ 90 % | One agent burns most tokens for a small result | tokens per agent, output/total ratio, cache hit (`--deep`) |
| **Context handoff** | Paths passed, no re-reading, no re-pasting | Same files read by 3+ agents, reports pasted in prompts | duplicated reads (`--deep`), prompt sizes, main session re-reading reports |
| **Flow and order** | Order matches `CLAUDE.md`, independent steps parallel | Skipped or extra steps, serial where parallel was possible | agent launch order and start times |
| **Friction** | No tool errors, no hook denials, no questions back | Repeated hook denials, retries, `BLOCKED` | errors and hook denials with samples, «Потрібні уточнення» |
| **Human load** | Only the planned gates, clear questions | Many unplanned interventions or corrections | user answers outside gates, corrections, waiting-for-user share of wall time |
| **Review precision** | ≥ 80 % of findings accepted, none repeated across rounds | Most findings rejected as noise | accepted / (accepted + rejected) per reviewer (`ledger.mjs reviewers` for history) |

## Reading the signals

- **Hook denial** = the agent tried a command its role does not allow. Ask: is the prompt
  missing the allowed form, or is the hook too strict? Propose a change to one of them.
- **Long run, small output** = the agent explored more than it needed. Ask: which facts could
  the orchestrator have passed (paths, previous report)?
- **Duplicated reads** of the same spec, plan or CLAUDE.md by several agents are normal up to
  a point. Flag them when a large file is read by 3+ agents, or when an agent re-derives what
  an earlier report already states.
- **Misses** are judged against what later stages found: a verifier gap = an implementer miss,
  a user correction of a spec = a spec-creator or analysis miss.
- **Spawn overhead** = first-call prompt size. Compare it with what the agent used: a preloaded
  skill of ≈2k tokens the agent never applied, paid on every spawn, is a proposal to load it on
  demand. Several spawns of the same agent multiply it.
- **Time split**: agents' serial sum ≫ union means parallelism worked; serial ≈ union with
  independent steps means it was missed. A large waiting-for-user share includes the user being
  away; judge it only together with the number of turns and questions.
- **Cost**: $ is computed from `references/pricing.json`; prefer $ over raw tokens when
  comparing agents on different models (cache reads are cheap, output is expensive).
- **Follow-ups**: an applied proposal whose metric did not move is itself a finding: say so
  and propose reverting or a different fix.
- Compare like with like: a `/new-spec` run with a `/new-spec` run in the ledger.
