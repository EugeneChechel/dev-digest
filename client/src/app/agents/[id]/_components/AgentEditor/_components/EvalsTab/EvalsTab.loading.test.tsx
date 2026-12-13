// Covers:
//   - NFR-6: while the cases and runs load, the Evals tab shows a status named "Loading…" with aria-busy="true"
//   - NFR-6: once the data arrives the loading status is gone
// The API boundary is a routed fetch mock. Fixed system time; real time still advances (shouldAdvanceTime).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";
import { evalCase, mockApi, NOW, renderEval, runSummary } from "@/test/eval-harness";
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

describe("EvalsTab loading state (NFR-6)", () => {
  it("announces loading until the requests finish, then removes it", async () => {
    mockApi({
      "GET /agents/agent-1/eval-cases": { body: { dataset_version: 3, cases: [evalCase({ status: "pass" })] } },
      "GET /agents/agent-1/eval-runs": { body: [runSummary()] },
      "GET /eval/dashboard": { body: { agents: [], recent_runs: [] } },
    });
    renderEval(<EvalsTab agent={AGENT} />);

    // before the requests settle the tab is a busy status region with an accessible name
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveAttribute("aria-busy", "true");

    // the loaded content replaces it
    expect(await screen.findByText("off-by-one")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument());
  });
});
