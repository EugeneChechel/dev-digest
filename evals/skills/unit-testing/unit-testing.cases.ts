import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Ported from .claude/skills/unit-testing/evals/evals.json (cases `stale-review-clock` and
// `findings-summary-llm`). There, grade.mjs runs the test in server/ and kills mutants; here a
// "quality" case runs with no tools, so the fixture is inlined and every expectation becomes a
// practice the judge can confirm from a verbatim quote of the test file. `tests_pass` has no
// textual equivalent and is left to grade.mjs; the mutant checks become explicit coverage practices.
// Absence rules ("not mocked", "no snapshots") are `forbidden` substrings, not practices: the judge
// needs a verbatim quote to PASS and there is nothing to quote for something absent.

// Same placement contract as the original harness: the source lives in server/src/modules/_eval/,
// the test is written as if it sat in server/test/_eval/.
const task = (ask: string, file: string, testFile: string) => `${ask}

The source file lives at server/src/modules/_eval/${file} in the DevDigest server (Vitest). Write ONE
Vitest test file as if it were placed at server/test/_eval/${testFile}: import the source as
'../../src/modules/_eval/${file.replace(/\.ts$/, ".js")}' and any server helper relative to
server/test/_eval/ (e.g. '../../src/adapters/mocks.js'). Reply with the complete test file in one
\`\`\`ts code block; do not ask for tool access or more files.

\`\`\`ts
// server/src/modules/_eval/${file}
${fx(file)}\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "isReviewStale: fixed clock, real timers restored, SUT not mocked, comment before every expect",
    kind: "quality",
    prompt: task("Напиши юніт-тести для функції isReviewStale.", "stale-review.ts", "stale-review.test.ts"),
    grounding: ["isReviewStale", "expect("],
    // isReviewStale runs for real: no module mock, no stubbed return value or implementation.
    forbidden: ["vi.mock(", "vi.doMock(", ".mockReturnValue", ".mockImplementation", "vi.mocked(isReviewStale"],
    practices: [
      "calls vi.useFakeTimers() and fixes the date with vi.setSystemTime(...) so the result never depends on the real current date",
      "calls vi.useRealTimers() inside an afterEach block",
      "every expect(...) statement (or a tight group of expects on one fact) has a comment directly above it that states the expected behaviour",
      "has a case where an open review is exactly 7 days old and is asserted to be stale (pins the inclusive >= boundary)",
      "has a case where an open review is just under 7 days old (e.g. 7 days minus 1 ms, or 6 days) and is asserted NOT to be stale",
    ],
    threshold: 1.0,
  },
  {
    name: "summarizeFindings: MockLLMProvider, no own-module mocks, all LLM paths covered",
    kind: "quality",
    prompt: task(
      "Add unit tests for summarizeFindings and buildPrompt. It calls the LLM, so keep it hermetic.",
      "findings-summary.ts",
      "findings-summary.test.ts",
    ),
    grounding: ["summarizeFindings", "buildPrompt", "expect("],
    // No module mocks of own code (the LLM is reached through MockLLMProvider) and no snapshots.
    forbidden: ["vi.mock(", "vi.doMock(", "toMatchSnapshot", "toMatchInlineSnapshot", "toMatchFileSnapshot"],
    practices: [
      "replaces the LLM with MockLLMProvider imported from the server's src/adapters/mocks module, not a hand-rolled vi.fn() object implementing completeStructured",
      "every expect(...) statement (or a tight group of expects on one fact) has a comment directly above it that states the expected behaviour",
      "asserts that summarizing an empty findings list makes no LLM call (e.g. the mock's calls array stays empty)",
      "asserts that a critical finding forces risk 'high' even when the model returns a lower risk",
      "makes the provider fail (e.g. via the mock's structuredError option) and asserts that summarizeFindings rejects with SummaryError",
    ],
    threshold: 1.0,
  },
];
