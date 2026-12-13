---
name: unit-testing
description: "Rules for writing ordinary DevDigest unit tests (*.test.ts / *.test.tsx run by Vitest in client/, server/, reviewer-core/, mcp/): a fixed clock, cleanup after every test, doubles only at I/O boundaries, LLM calls only through a fake provider (MockLLMProvider), no snapshots of dynamic output, and a comment stating the expected behaviour before every assertion. Use when writing, extending or reviewing a unit test, or when a unit test is flaky because of time, leaked mocks or snapshot churn. Not for *.it.test.ts integration tests (testcontainers) or e2e flows. Companion skills to call on demand: react-testing-library (React components and hooks: RTL queries, userEvent, async patterns) and engineering-insights (read the module's INSIGHTS.md before writing tests, append new gotchas after)."
---

# Unit testing (DevDigest)

Rules for ordinary `*.test.ts` / `*.test.tsx` files. Integration tests
(`*.it.test.ts`, real Postgres) and e2e flows have their own rules in
`TESTING.md` and `e2e/CLAUDE.md`. Which layer to test and which fakes a ring
uses: `.claude/skills/onion-architecture/references/testing.md` (OA-T1).

Companion skills, call them with `Skill` when needed:

- `react-testing-library` — component and hook tests in `client/`.
- `engineering-insights` — read `<module>/INSIGHTS.md` before, append after.

## 1. Fixed clock

A test never depends on the real time. Anything that reads `Date.now()`,
`new Date()`, timers or durations runs on a frozen clock.

```ts
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-15T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());
```

- Advance time explicitly (`vi.advanceTimersByTime`, `await vi.advanceTimersByTimeAsync`), never with real `setTimeout` waits or `sleep`.
- Use an ISO timestamp with `Z`, so the result does not depend on the machine's time zone.
- A time threshold (`>= 7 days`, `> 30s`, a TTL) is pinned from both sides against the frozen clock: one case exactly at the limit and one just short of it (1 ms or 1 unit less). "1 day old" does not test a 7-day limit; `>=` turning into `>` must make a test fail.
  ```ts
  // isTokenExpired: expired when age >= TOKEN_TTL_MS (frozen clock from the block above)
  const NOW = new Date('2026-01-15T10:00:00Z').getTime();
  it('expires exactly at the TTL', () => {
    // a token exactly TOKEN_TTL_MS old is expired (pins >=)
    expect(isTokenExpired({ issuedAt: new Date(NOW - TOKEN_TTL_MS) })).toBe(true);
  });
  it('is still valid 1 ms before the TTL', () => {
    // a token 1 ms younger than the TTL is not expired
    expect(isTokenExpired({ issuedAt: new Date(NOW - TOKEN_TTL_MS + 1) })).toBe(false);
  });
  ```
- If the code accepts a `now` / clock parameter, pass a fixed value instead of faking timers.
- With RTL + fake timers: `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`.

## 2. Cleanup after every test

No test leaves state for the next one. The Vitest configs do not set
`restoreMocks` / `unstubGlobals`, so cleanup is explicit:

```ts
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
```

- Build fakes, stores and harnesses fresh in `beforeEach` or a `harness()` factory, never as shared module-level mutable state.
- Stub globals only with `vi.stubGlobal` / `vi.stubEnv` (not by assigning `globalThis.fetch` or `process.env.X`), so they can be undone.
- A Fastify app built in a test is closed in `afterEach` / `afterAll` (`await app.close()`).
- Temporary files and dirs go into `os.tmpdir()` and are removed in `afterEach`.
- Order independence: every test passes when run alone (`-t`) and in any order.

## 3. Doubles only at I/O boundaries

Replace only what crosses the process boundary: network, LLM, GitHub, git,
DB, file system, clock, randomness. Run your own code for real.

- server / reviewer-core: use the fakes from `server/src/adapters/mocks.ts` (`MockLLMProvider`, `MockGitHubClient`, `MockGitClient`, `MockEmbedder`) and in-memory stores that implement the module port (`server/test/pulls-service.test.ts` is the reference).
- client: mock at `src/lib/api.ts` or `fetch` — never your own components, hooks, context or helpers.
- mcp: a fake `fetchImpl` + SDK `Client` over `InMemoryTransport`.
- Domain helpers get no doubles at all. Needing a mock there means the code is not domain.
- Never `vi.mock` a module of the same package to reach internals, never assert on private state or call order of internals. Assert on returned values, rendered output or calls that cross a boundary.
- A missing fake is a product change (`ADAPTER` step), not something to improvise inside the test.

## 4. LLM only through a fake provider

No test calls a real model, and no test needs a key.

```ts
// structured output the engine should ground into findings
const llm = new MockLLMProvider('openai', { structured: fixture });
// failure path
const failing = new MockLLMProvider('openai', { structuredError: new Error('503') });
```

- Use `MockLLMProvider` from `server/src/adapters/mocks.ts` (reviewer-core imports it the same way, see `reviewer-core/test/run.test.ts`). An inline object typed `as unknown as LLMProvider` is fine only for a single method such as `listModels`.
- Model output is a fixed fixture in the test or `test/fixtures/`, never generated.
- Assert on what the code does with the output (findings, status, error) and, when it matters, on the request sent (`llm.calls`), not on the fake itself.
- When the code skips the model (empty input, cache hit, guard clause), assert `llm.calls` is empty (`expect(llm.calls).toHaveLength(0)`); the returned default alone does not prove no call was made.

## 5. No snapshots of dynamic output

- Do not use `toMatchSnapshot` / `toMatchInlineSnapshot` on output that contains time, ids, UUIDs, random values, costs, durations, paths or model text.
- Assert on the fields that define the behaviour: `toEqual` on a projected object, `toMatchObject`, `expect.any(String)` for ids.
- Prompt builders and formatters (`buildPrompt`, markdown renderers) get no snapshot either: write the expected string literally with `toBe`, or assert the lines that matter with `toContain` / `toMatch`. A snapshot hides the expectation and gets regenerated with `-u` instead of reviewed.
- Never update snapshots to turn a test green (`vitest -u`).

## 6. Comment with the expected behaviour before every assertion

Each `expect` (or tight group of `expect`s on the same fact) is preceded by a
one-line comment that states the behaviour in domain terms, so a failure reads
as a broken requirement.

```ts
// a finding outside the diff is dropped by grounding
expect(result.findings).toHaveLength(1);

// the run is marked failed and keeps the provider error
expect(run.status).toBe('failed');
expect(run.error).toContain('503');
```

The comment sits on the line directly above the `expect`, after the arrange/act
code, never at the top of the `it` body with setup in between. A comment that
opens the test describes the test, not the assertion:

```ts
// ✗ comment is separated from the assertion by setup
it('trims the headline', async () => {
  // headline is trimmed
  const llm = new MockLLMProvider('openai', { structured: { headline: '  Hi  ', risk: 'low' } });
  const result = await summarizeFindings(llm, 'm', findings);
  expect(result.headline).toBe('Hi');
});

// ✓ comment directly above the expect it explains
it('trims the headline', async () => {
  const llm = new MockLLMProvider('openai', { structured: { headline: '  Hi  ', risk: 'low' } });
  const result = await summarizeFindings(llm, 'm', findings);
  // the model's headline is returned without surrounding whitespace
  expect(result.headline).toBe('Hi');
});
```

The comment says *what must hold*, not *what the code does* ("checks length"
is not a behaviour). If you cannot write it, the assertion is not needed.

This rule slips most in long files. Typical misses:

- the comment is above `it(...)` or above the act line (`const result = …`), not above the `expect`;
- one comment covers a run of `expect`s on *different* facts (model, schema name, messages): split
  them, one comment per fact;
- `await expect(...).rejects…` and an `expect` that follows another without a blank line get no comment.

Lines that only pull out a value for the assertion go *above* the comment, so the comment touches
the `expect`:

```ts
// ✗ the extraction line separates the comment from the expect
// the LLM is called with the requested model
const call = llm.calls[0];
expect(call.model).toBe('gpt-4-turbo');

// ✓ extract first, then comment, then expect
const call = llm.calls[0];
// the LLM is called with the requested model
expect(call.model).toBe('gpt-4-turbo');
```

Assert a rejection with `.rejects`, never with `try`/`catch` or `.then(ok, fail)`. Those push the
`expect` into a nested block away from its comment, and a `throw new Error('should have thrown')`
inside `try` is caught by its own `catch`:

```ts
// ✗ the comment sits above try; the expects in catch have none
try {
  await summarizeFindings(llm, 'm', findings);
  throw new Error('should have thrown');
} catch (err) {
  expect(err).toBeInstanceOf(SummaryError);
}

// ✓ one promise, each rejection fact commented directly above its expect
const result = summarizeFindings(llm, 'm', findings);
// a provider failure is wrapped in SummaryError
await expect(result).rejects.toBeInstanceOf(SummaryError);
// the wrapper keeps the provider error as its cause
await expect(result).rejects.toMatchObject({ cause: providerError });
```

**Final pass, before you reply:** go through the file top to bottom and, for every line containing
`expect(`, look at the line directly above it. It must be a `//` behaviour comment, or another
`expect` on the same fact under that comment. If it is code, a blank line or `it(`, add or move the
comment.

## Checklist before finishing

- [ ] Clock frozen wherever time is read; real timers restored; time thresholds pinned at and just under the limit.
- [ ] `afterEach` undoes mocks, globals, envs, apps, temp files.
- [ ] Doubles only at I/O boundaries; own code runs for real.
- [ ] LLM only via `MockLLMProvider` / stub, fixed fixtures.
- [ ] No snapshot of dynamic output.
- [ ] Every assertion has a behaviour comment on the line directly above it (not at the top of the test, not above the act line): checked with the final pass from section 6.
- [ ] The test fails if the behaviour is removed (name the regression).
- [ ] Ran `scripts/check.sh <module> fast <test file>`.
