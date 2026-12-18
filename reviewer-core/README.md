# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · repo map"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

The engine also accepts optional prompt slots the **later milestones** start
feeding it — `skills` (M2), `memory` (M7), `specs` (M5), `callers` — plus a
`reduce()`/map-reduce path and a `toReview()` CI payload helper used from M6.
In the starter the server passes only the diff, system prompt, and repo map; the
extra slots are omitted, so `assemblePrompt` simply leaves those sections out.

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` / `StructuredOutputError` / `isStructuredOutputError`
(structured output), `INJECTION_GUARD` (prompt), `parseUnifiedDiff` (raw `git diff`
→ `UnifiedDiff`; the server's `adapters/git/diff-parser.ts` re-exports it),
`mergeModelFindings` / `MergedFinding` (multi-model consensus), `groupFindings` /
`FindingGroup` (the same match rule, returning every member of each group with its
source — used by the server's multi-agent disagreements), plus the `run`
entrypoint and `reduce`.

`StructuredOutputError` is thrown when the model answered but its output never
matched the schema; use `isStructuredOutputError` to tell it from transport or
auth failures. `StructuredRequest` (in `@devdigest/shared`) has two optional
fields the OpenRouter client honours: `transportRetries` (HTTP retries; `0` means
exactly one HTTP request, independent of `maxRetries`, which is the schema repair
loop) and `signal` (cancels the in-flight request). The SDK `timeout` is passed
per request only together with a pinned `transportRetries`; without it the
client keeps its defaults. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

**Prompt caching.** The map-reduce chunks of one review repeat everything before the
diff (`DIFF_HEADING`), so `reviewPullRequest` sets `cacheContext` on their calls. For
`anthropic/*` models `OpenRouterProvider` then sends that part with
`cache_control: ephemeral` (`markCacheableContext`); later chunks read it at the cache
price. Other OpenRouter models cache a repeated prefix by themselves. A single-pass call
is never marked: a cache write costs more than a plain call.

## Cross-vendor review (XR)

`scripts/cross-review.sh` (repo root) runs this engine on a **local** `git diff`
with non-Anthropic models through `OpenRouterProvider`. It needs no server, DB,
GitHub or push. The `/run-plan` and `/sdd` pipelines use it as the XR stage: their
own authors and reviewers are Claude models, which share blind spots.

```mermaid
flowchart LR
  GIT["git diff base...head<br/>(lockfiles excluded)"] --> PARSE["parseUnifiedDiff"]
  PARSE --> A["reviewPullRequest<br/>openai/…"]
  PARSE --> B["reviewPullRequest<br/>deepseek/…"]
  A --> M["mergeModelFindings<br/>file + lines ±3 + title/category"]
  B --> M
  M --> OUT["&lt;out&gt;.json + &lt;out&gt;.md<br/>XR-n · agreed · models"]
```

- **Models:** `DEFAULT_REVIEWERS` at the top of `scripts/cross-review.ts`; override
  them with `--model <id>` (repeatable). See
  [choosing-a-model](../docs/agent-prompts/choosing-a-model.md#cross-vendor-review-xr).
- **Key:** `OPENROUTER_API_KEY` from `~/.devdigest/secrets.json` (or
  `DEVDIGEST_SECRETS_PATH`), then env. It is never printed.
- **Status:** `ok` / `partial` (one model failed) / `skipped` (no key, network
  down, empty or too large diff). Exit 0 for all three; exit 1 for a runtime error,
  2 for a usage error. `--dry-run` prints diff stats without the network.
- **Typecheck:** `npm run typecheck` here also checks the script
  (`scripts/tsconfig.cross-review.json`).

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
