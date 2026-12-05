# EARS for DevDigest specs

EARS (Easy Approach to Requirements Syntax; Mavin, Wilkinson, Harwood, Novak —
Rolls-Royce, IEEE RE'09) separates the condition from the system response.
DevDigest specs are in English: triggers in capitals, `shall` marks a mandatory
requirement. One sentence = one behaviour = one `AC-n`.

## Patterns

| Pattern | Form | DevDigest example |
|---|---|---|
| Ubiquitous | `The <system> shall <response>.` | `The API shall scope every /skills route to the caller's workspace.` |
| Event-driven | `WHEN <trigger>, the <system> shall <response>.` | `WHEN the user clicks Resync, the Blast radius card shall call POST /repos/:id/resync.` |
| State-driven | `WHILE <state>, the <system> shall <response>.` | `WHILE a review run is running, the timeline shall show a live status.` |
| Unwanted behaviour | `IF <unwanted condition>, THEN the <system> shall <response>.` | `IF no GitHub token is configured, THEN GET /pulls/:id/history shall return 400 github_unavailable.` |
| Optional feature | `WHERE <feature is enabled>, the <system> shall <response>.` | `WHERE a Settings override exists, the intent call shall use that model.` |
| Complex | combine: `WHILE …, WHEN …, the … shall …` | `WHILE comments are hidden, WHEN a run finishes, the diff viewer shall update the counters but keep comments hidden.` |

`<system>` is a concrete, observable part, named the same way across specs:
`the API`, `the PR page`, `the Blast radius card`, `the classifier`, `the run executor`,
`the MCP server`, `the <tool> tool`. Not "the system", not "the code".

## Bad → good

| Bad | Why | Good |
|---|---|---|
| `The page should load fast.` | vague, no `shall` | `WHEN the user opens the PR page, the Blast radius card shall render within 1 s for ≤ 50 symbols.` |
| `When the run fails the API returns an error and logs it.` | lowercase trigger, two behaviours | `IF a run fails, THEN the API shall return 502.` + `IF a run fails, THEN the run executor shall log the reason.` |
| `IF the token is missing, the API shall return 400.` | `IF` without `THEN` | `IF the token is missing, THEN the API shall return 400 github_unavailable.` |
| `The service shall call repoIntel.getBlastRadius in blast/service.ts.` | implementation | `The API shall read the blast map only from the repo-intel index and never from the clone.` |
| `The UI shall handle errors properly.` | not verifiable | `IF loading the intent fails, THEN the INTENT card shall show the error message and a Retry button.` |
| `The list shall show findings and/or warnings as needed.` | ambiguous | one AC per case, each with an exact condition |

## Verification hint

Every AC ends with `(verify: <level>[, <level>])`: `unit` (pure logic, a component),
`it` (integration with the DB or a route), `e2e` (browser journey), `contract` (Zod
schema, route response shape), `manual` (only when automation is impossible; say why
in Open questions). Example:
`IF no GitHub token is configured, THEN GET /pulls/:id/history shall return 400 github_unavailable. (verify: it)`

## Checklist per AC

- Starts with `The` / `WHEN` / `WHILE` / `IF` / `WHERE`; `IF` has `THEN`; contains `shall`; ends with `(verify: …)`.
- One response. Two `shall` → split (unless one is the explicit negative, e.g. "and shall never call a model").
- Verifiable by a test or a command; numbers instead of adjectives.
- Names observable behaviour (UI, API response, log, trace, stored data), not code.
- Uses the glossary term for the actor and the object.
- Referenced from a user story or edge case, or it is a ubiquitous / NFR-like rule.
