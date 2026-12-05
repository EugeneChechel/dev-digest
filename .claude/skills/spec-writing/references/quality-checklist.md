# Requirement quality checklist

Based on the characteristics of good requirements in ISO/IEC/IEEE 29148, adapted to
DevDigest. Apply to every `AC-n`, `NFR-n` and to the spec as a whole.

## Per requirement

| Characteristic | Question | Typical fix |
|---|---|---|
| Necessary | Does a goal or user story need it? | Drop it or add the story. |
| Singular | One behaviour? | Split into several `AC-n`. |
| Unambiguous | One reading only? No `fast`, `properly`, `etc.`, `and/or`, `as needed`? | Number, exact state, exact text. |
| Verifiable | Can a unit / integration / e2e test or a command prove it? | Rewrite or move to NFR with a metric. |
| Feasible | Possible with current data and modules (check contracts, repo-intel, GitHub limits)? | Open question or `потрібен researcher`. |
| Implementation-free | Says *what*, not *how*? | See below. |
| Traceable | Linked from a US / EC, with a stable `AC-n`? | Add `→ AC-n`. |
| Consistent | No conflict with other AC, specs, ADR, INSIGHTS? | Resolve or Open question. |

## Spec as a whole

- **Complete:** every UI state, error path and party-down case from the analysis checklist is an AC, an EC → AC, or a non-goal.
- **Bounded:** non-goals name what users might expect but will not get.
- **One module per file:** a cross-module feature has one spec per `specs/<module>/`, cross-linked in `Related:`.
- **Honest:** undecided items are Open questions with a recommendation, never invented requirements.

## Traceability

`G-n → US-n → AC-n → (verify: …)` without gaps: every goal has a story, every story
names its goal and AC (`(G-1 → AC-1, AC-2)`), every non-ubiquitous AC is referenced by
a US, EC, NFR or untrusted input, every EC → AC | NG, every untrusted input → AC.
The spec-creator returns the full matrix (goal · story · AC · verify · EC · NFR) in its
report; the linter flags goals without stories (`trace-goal`) and orphan AC (`trace-orphan`).

## Non-functional requirements

Mandatory categories: `performance`, `cost`, `security`, `compatibility`,
`observability`, `testing`; for client specs also `a11y`, `i18n`; optional
`rate-limit`, `usability`. Each is measurable (a number, a cap, model calls per
action, a log line or trace field) and has `(verify: …)`, or says `n/a: <reason>`.
Architecture and code structure are not NFR.

| Category | Measurable example |
|---|---|
| performance | `The Blast radius card shall render ≤ 50 symbols within 1 s after the response.` |
| cost | `Viewing the card makes no model call.` |
| security | `Every PR text in the prompt is inside <untrusted>; no local path in output.` |
| compatibility | `A trace stored before this feature parses and shows —.` |
| observability | `One info log line per request with counts and degraded reason.` |
| testing | `All suites are hermetic: no real LLM or GitHub call.` |

## What vs how

The spec-creator writes the spec; the implementation-planner takes the `approved`
spec as input and writes the plan.

| Belongs in the spec | Belongs in the plan |
|---|---|
| Behaviour, states, errors, limits, user-visible copy intent | Files, folders, modules, classes, functions |
| Mermaid workflow (`flowchart`, `stateDiagram-v2`) | Hooks, query keys, components layout |
| Mermaid `sequenceDiagram` of service / module communication (sync vs job / SSE, party down) | Onion layers, DI wiring, repositories |
| Boundary contracts: route + method, meaning of fields, error codes, events, MCP tool args, `@devdigest/shared` contract name | Column types, indexes, migration names |
| Constraints the user decided ("no model call", "only from the index", "hermetic tests") as AC / NFR | Library choice, algorithm, step order, commits |

If a "how" detail matters and is undecided, write it as an Open question marked `для planner`.

## Diagrams

- Put the user workflow in `## Problem and user` or `## User stories`, states above the AC, communication in `## Inputs and provenance`.
- Every diagram is backed by AC for its key transitions; a diagram illustrates requirements, it never replaces them.
- Mark trust boundaries in sequence diagrams (`box` or a note where data becomes untrusted).
