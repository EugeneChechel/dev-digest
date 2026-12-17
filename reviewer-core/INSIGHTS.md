# reviewer-core — insights

Gotchas and lessons learned. Imported into CLAUDE.md, so keep it lean (~80 lines).
**Append-only**, written by the `engineering-insights` skill (`.claude/skills/engineering-insights`).
Format: `- **YYYY-MM-DD · title** → why → ALWAYS/NEVER do X. _(evidence: path + symbol)_` (one line, no line numbers).
Never edit or delete entries in a session; supersede with a new dated entry. Pruning is a human task.

## What Works

## What Doesn't Work
- **Prompt-injection defense is the shared `INJECTION_GUARD`, not text filtering** → a keyword denylist only catches one phrasing, in one language.
- **2026-11-29 · Review calls without maxTokens fail with OpenRouter 402** → OpenRouter reserves the model's full output window (e.g. 131072) against the key's credit limit and rejects up front ('You requested up to 131072 tokens, but can only afford N') → ALWAYS pass an explicit maxTokens on every completeStructured call. _(evidence: src/review/run.ts `DEFAULT_REVIEW_MAX_OUTPUT_TOKENS`)_
- **2026-12-05 · server/src/adapters/mocks.ts must not import @devdigest/reviewer-core aliases unresolved here** → test/run.test.ts imports the server mocks, and any mocks import chain reaching platform/structured.ts (re-exports '@devdigest/reviewer-core') fails to load unless vitest.config.ts aliases it → ALWAYS keep the '@devdigest/reviewer-core' alias in reviewer-core/vitest.config.ts when server mocks gain engine imports. _(evidence: vitest.config.ts alias, server/src/adapters/mocks.ts StructuredOutputError)_

## Codebase Patterns
- **`@devdigest/shared` resolves to `../server/src/vendor/shared`** → a server contract change can break this package's typecheck.

## Tool & Library Notes
- **Uses npm, not pnpm** (`package-lock.json`) → don't add a pnpm lockfile.
- **2026-12-07 · Type-checking engine consumers outside reviewer-core needs typeRoots** → a tsconfig in scripts/ that extends reviewer-core/tsconfig.json fails on `types: ["node"]` because @types/node is only in reviewer-core/node_modules (tsx at runtime is fine with `--tsconfig reviewer-core/tsconfig.json`) → ALWAYS set `typeRoots: ["../reviewer-core/node_modules/@types"]` in such a tsconfig. _(evidence: scripts/tsconfig.cross-review.json, reviewer-core/package.json `typecheck`)_
- **2026-12-16 · agent-runner bundles the engine with esbuild aliases + a createRequire banner** → `openai` (CJS) calls require() on node builtins and crashes a bare ESM bundle with 'Dynamic require'; a child tsconfig's `paths` REPLACES the base map, so agent-runner re-declares shared, reviewer-core and zod → ALWAYS keep the banner and the zod alias (one zod for shared + engine) in agent-runner/build.mjs, and run its bundle against local HTTP stubs after engine import changes. _(evidence: agent-runner/build.mjs, agent-runner/tsconfig.json)_

## Recurring Errors & Fixes

## Session Notes
- **2026-12-07** · Cross-vendor review (XR): parseUnifiedDiff moved into the engine, mergeModelFindings consensus, scripts/cross-review.sh over OpenRouter, XR stage in /run-plan and /sdd.

## Open Questions
