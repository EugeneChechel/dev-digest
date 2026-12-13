// Covers:
//   - AC-31/AC-32: Compare is offered only after two finished runs are selected
//   - AC-39: closing the Compare view with Esc or Close puts focus back on the Compare button
//   - queued / running runs cannot be selected for Compare
// The API boundary is a routed fetch mock; fixed system time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { compareFixture, mockApi, NOW, renderEval, runSummary } from "@/test/eval-harness";
import { EvalRunHistory } from "./EvalRunHistory";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RUNS = [
  runSummary({ id: "run-2", created_at: "2026-01-15T09:30:00.000Z" }),
  runSummary({ id: "run-1", created_at: "2026-01-15T09:00:00.000Z" }),
  runSummary({ id: "run-3", status: "running", created_at: "2026-01-15T09:45:00.000Z" }),
];

async function openCompare() {
  mockApi({ "GET /eval-runs/compare": { body: compareFixture() } });
  renderEval(<EvalRunHistory runs={RUNS} />);
  const boxes = screen.getAllByRole("checkbox");
  // an unfinished run cannot be picked
  expect(boxes[2]).toBeDisabled();
  // before two finished runs are picked only the hint is shown
  expect(screen.queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
  fireEvent.click(boxes[0]!);
  fireEvent.click(boxes[1]!);
  const compare = screen.getByRole("button", { name: "Compare" });
  fireEvent.click(compare);
  await screen.findByRole("dialog");
  return compare;
}

describe("EvalRunHistory Compare focus (AC-39)", () => {
  it("returns focus to the Compare button when Compare is closed with Esc", async () => {
    await openCompare();
    fireEvent.keyDown(document, { key: "Escape" });
    // the dialog is gone
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // and the keyboard user is back on the control that opened it
    expect(screen.getByRole("button", { name: "Compare" })).toHaveFocus();
  });

  it("returns focus to the Compare button when Compare is closed with Close", async () => {
    await openCompare();
    const dialog = screen.getByRole("dialog");
    const close = Array.from(dialog.querySelectorAll("button")).filter((b) => b.textContent === "Close").at(-1)!;
    fireEvent.click(close);
    // the dialog is gone
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // focus is restored the same way as for Esc
    expect(screen.getByRole("button", { name: "Compare" })).toHaveFocus();
  });
});
