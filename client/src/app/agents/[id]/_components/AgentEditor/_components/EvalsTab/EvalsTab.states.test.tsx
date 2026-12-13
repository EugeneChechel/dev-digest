// Covers:
//   - AC-22: Delete asks "Delete eval case <name>? Past runs keep their copy."; DELETE is sent only after confirming, Keep cancels
//   - AC-27: a run that ended failed shows its error text and Run is enabled again
//   - AC-45: a failed load of the Evals tab shows the error with Retry, and Retry loads the cases
// The API boundary is a routed fetch mock. Fixed system time; real time still advances (shouldAdvanceTime)
// so Testing Library polling works.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";
import { evalCase, mockApi, NOW, renderEval, runSummary, type Routes } from "@/test/eval-harness";
import { EvalsTab } from "./EvalsTab";

const AGENT = { id: "agent-1", name: "Reviewer", version: 2 } as Agent;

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

function base(over: Routes = {}): Routes {
  return {
    "GET /agents/agent-1/eval-cases": { body: { dataset_version: 3, cases: [evalCase({ status: "pass" })] } },
    "GET /agents/agent-1/eval-runs": { body: [runSummary()] },
    "GET /eval/dashboard": { body: { agents: [], recent_runs: [] } },
    ...over,
  };
}

describe("EvalsTab states", () => {
  it("AC-22: deletes a case only after the confirmation, and Keep cancels", async () => {
    const api = mockApi(base({ "DELETE /eval-cases/case-1": { body: { ok: true } } }));
    renderEval(<EvalsTab agent={AGENT} />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete eval case off-by-one" }));
    // the prompt names the case and says past runs keep their copy
    expect(screen.getByRole("alert")).toHaveTextContent("Delete eval case off-by-one? Past runs keep their copy.");
    // nothing is deleted by opening the prompt
    expect(api.count("DELETE", "/eval-cases/case-1")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    // Keep closes the prompt and still sends nothing
    expect(screen.queryByText(/Past runs keep their copy/)).not.toBeInTheDocument();
    expect(api.count("DELETE", "/eval-cases/case-1")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Delete eval case off-by-one" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    // only the confirmation sends the DELETE
    await waitFor(() => expect(api.count("DELETE", "/eval-cases/case-1")).toBe(1));
  });

  it("AC-27: shows the error text of a failed run and lets the user run again", async () => {
    mockApi(
      base({
        "GET /agents/agent-1/eval-runs": {
          body: [runSummary({ id: "run-f", status: "failed", error: "every case errored", recall: null, precision: null })],
        },
      }),
    );
    renderEval(<EvalsTab agent={AGENT} />);

    // the run's own error text is shown
    expect(await screen.findByText("The run failed: every case errored")).toBeInTheDocument();
    // a failed run does not block the next one
    await waitFor(() => expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled());
  });

  it("AC-27: a failed run without text still says it failed", async () => {
    mockApi(base({ "GET /agents/agent-1/eval-runs": { body: [runSummary({ id: "run-f", status: "failed", error: null })] } }));
    renderEval(<EvalsTab agent={AGENT} />);
    // the generic failure line replaces the missing error text
    expect(await screen.findByText("The run failed.")).toBeInTheDocument();
  });

  it("AC-45: shows a load error with Retry that reloads the tab", async () => {
    let calls = 0;
    mockApi(
      base({
        "GET /agents/agent-1/eval-cases": () => {
          calls += 1;
          return calls === 1
            ? { status: 500, body: { error: { code: "x", message: "boom" } } }
            : { body: { dataset_version: 3, cases: [evalCase()] } };
        },
      }),
    );
    renderEval(<EvalsTab agent={AGENT} />);

    // the tab explains the failure instead of staying empty
    expect(await screen.findByText("Could not load the evals of this agent.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    // Retry brings the cases back
    expect(await screen.findByText("off-by-one")).toBeInTheDocument();
    expect(screen.queryByText("Could not load the evals of this agent.")).not.toBeInTheDocument();
  });
});
