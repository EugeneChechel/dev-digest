// Covers:
//   - AC-38: Compare lists model, provider, eval set version, cost and skill versions of both runs and marks only the values that differ
//   - AC-48: the Compare dialog keeps Tab inside itself, closes on Esc and on Close
//   - NFR-6: while the comparison loads the dialog title says "Loading comparison…"
// The API boundary is a routed fetch mock; fixed system time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { compareFixture, mockApi, NOW, renderEval, runConfig, runSummary } from "@/test/eval-harness";
import { CompareModal } from "./CompareModal";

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

const skill = (version: number) => ({ id: "s1", name: "Security", version, description: "d", body: "b" });

describe("CompareModal config table (AC-38)", () => {
  it("shows both values of every setting and marks only the ones that differ", async () => {
    mockApi({
      "GET /eval-runs/compare": {
        body: compareFixture({
          base: runSummary({ id: "run-1", dataset_version: 3, cost_usd: 0.05 }),
          head: runSummary({ id: "run-2", dataset_version: 3, cost_usd: 0.08 }),
          base_config: runConfig({ model: "gpt-4.1", provider: "openai", skills: [skill(1)] }),
          head_config: runConfig({ model: "gpt-4.1-mini", provider: "openai", skills: [skill(2)] }),
        }),
      },
    });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);
    await screen.findByRole("heading", { name: "Config" });

    const row = (label: string) => screen.getByText(label, { selector: "th" }).closest("tr")!;
    // a changed model shows old and new values and the mark
    expect(within(row("Model")).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(row("Model")).getByText(/gpt-4\.1-mini/)).toBeInTheDocument();
    expect(within(row("Model")).getByText("differs")).toBeInTheDocument();
    // a changed skill version is shown for both runs and marked
    expect(within(row("Skills")).getByText("Security v1")).toBeInTheDocument();
    expect(within(row("Skills")).getByText(/Security v2/)).toBeInTheDocument();
    expect(within(row("Skills")).getByText("differs")).toBeInTheDocument();
    // a changed cost is marked
    expect(within(row("Cost")).getByText("$0.050")).toBeInTheDocument();
    expect(within(row("Cost")).getByText(/\$0\.080/)).toBeInTheDocument();
    expect(within(row("Cost")).getByText("differs")).toBeInTheDocument();
    // unchanged provider and eval set are shown but not marked
    expect(within(row("Provider")).getAllByText(/openai/)).toHaveLength(2);
    expect(within(row("Provider")).queryByText("differs")).not.toBeInTheDocument();
    expect(within(row("Eval set")).getAllByText("d3")).toHaveLength(2);
    expect(within(row("Eval set")).queryByText("differs")).not.toBeInTheDocument();
  });

  it("marks a changed provider and eval set version", async () => {
    mockApi({
      "GET /eval-runs/compare": {
        body: compareFixture({
          same_dataset: false,
          base: runSummary({ id: "run-1", dataset_version: 2 }),
          head: runSummary({ id: "run-2", dataset_version: 3 }),
          base_config: runConfig({ provider: "openai" }),
          head_config: runConfig({ provider: "anthropic" }),
        }),
      },
    });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);
    await screen.findByRole("heading", { name: "Config" });
    const row = (label: string) => screen.getByText(label, { selector: "th" }).closest("tr")!;
    // each differing setting carries its own mark
    expect(within(row("Provider")).getByText("differs")).toBeInTheDocument();
    expect(within(row("Eval set")).getByText("differs")).toBeInTheDocument();
    // and a setting that is equal does not
    expect(within(row("Model")).queryByText("differs")).not.toBeInTheDocument();
  });
});

describe("CompareModal focus and states", () => {
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  it("AC-48: wraps Tab inside the dialog and closes on Esc and on Close", async () => {
    mockApi({ "GET /eval-runs/compare": { body: compareFixture() } });
    const onClose = vi.fn();
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={onClose} />);
    await screen.findByRole("heading", { name: "Config" });

    const dialog = screen.getByRole("dialog");
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0]!;
    const last = items[items.length - 1]!;
    // focus is inside the dialog once it has opened
    expect(dialog.contains(document.activeElement)).toBe(true);
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    // Tab from the last control returns to the first one
    expect(first).toHaveFocus();
    first.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    // Shift+Tab from the first control goes to the last one
    expect(last).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    // Esc closes the dialog
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    // so does the Close button
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("NFR-6: shows the loading title while the comparison loads", () => {
    mockApi({ "GET /eval-runs/compare": () => ({ body: compareFixture() }) });
    renderEval(<CompareModal baseId="run-1" headId="run-2" onClose={vi.fn()} />);
    // the title says what is happening before any data arrives
    expect(screen.getByText("Loading comparison…")).toBeInTheDocument();
  });
});
