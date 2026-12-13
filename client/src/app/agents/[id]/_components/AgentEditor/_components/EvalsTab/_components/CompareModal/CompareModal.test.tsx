// Covers:
//   - promptLineDiff: added, removed and unchanged lines; identical prompts have no change
//   - CompareModal shows metric changes with signed deltas, fixed and regressed case names and the prompt diff
//   - CompareModal warns when the two runs used different eval sets
//   - CompareModal shows a retryable error when the comparison cannot be loaded
// The API boundary is a routed fetch mock; no real server.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { compareFixture, mockApi, renderEval } from "@/test/eval-harness";
import { CompareModal } from "./CompareModal";
import { hasPromptChange, promptLineDiff } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("promptLineDiff", () => {
  it("marks added and removed lines and keeps unchanged ones", () => {
    const lines = promptLineDiff("a\nb\nc", "a\nB\nc\nd");
    // the replaced line is removed then added, the tail line is added
    expect(lines).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
    // identical prompts are not a change
    expect(hasPromptChange(promptLineDiff("x\ny", "x\ny"))).toBe(false);
  });
});

describe("CompareModal", () => {
  it("shows deltas, fixed / regressed cases and the prompt diff as plain text", async () => {
    mockApi({ "GET /eval-runs/compare": { body: compareFixture() } });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);

    // the title names both agent versions
    expect(await screen.findByText("v1 → v2")).toBeInTheDocument();
    // recall moved from 50% to 75% with a signed delta
    const recall = screen.getByText("Recall").closest("li")!;
    expect(within(recall).getByText("50% → 75%")).toBeInTheDocument();
    expect(within(recall).getByText("▲ +25%")).toBeInTheDocument();
    // fixed and regressed cases are listed by name
    expect(screen.getByText("Fixed (1)")).toBeInTheDocument();
    expect(screen.getByText("case-fixed")).toBeInTheDocument();
    expect(screen.getByText("Regressed (1)")).toBeInTheDocument();
    expect(screen.getByText("case-regressed")).toBeInTheDocument();
    // the added prompt line is shown for screen readers too
    expect(screen.getByText("Check nulls.")).toBeInTheDocument();
    // same dataset: no warning
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("warns when the runs used different eval sets", async () => {
    const base = compareFixture();
    mockApi({
      "GET /eval-runs/compare": {
        body: compareFixture({ same_dataset: false, base: { ...base.base, dataset_version: 2 } }),
      },
    });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);
    // deltas are flagged as not like for like
    expect(await screen.findByRole("alert")).toHaveTextContent("Different eval sets (d2 vs d3)");
  });

  it("shows a load error with Retry", async () => {
    mockApi({ "GET /eval-runs/compare": { status: 500, body: { error: { code: "x", message: "boom" } } } });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);
    // the user can retry a failed comparison
    expect(await screen.findByText("Could not load the comparison.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
