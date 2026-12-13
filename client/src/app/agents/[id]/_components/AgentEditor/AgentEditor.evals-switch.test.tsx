// Covers:
//   - CR-17: after a run is started on agent A, switching the same AgentEditor instance to agent B
//     (no unmount) shows B's own Evals tab: no progress of A's run and Run all evals is enabled
// The API boundary is a routed fetch mock. Fixed system time; real time still advances (shouldAdvanceTime)
// so Testing Library polling works.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";
import { evalCase, mockApi, NOW, renderEval, runSummary } from "@/test/eval-harness";
import { AgentEditor } from "./AgentEditor";

const AGENT_A = { id: "agent-1", name: "Reviewer", version: 2 } as Agent;
const AGENT_B = { id: "agent-2", name: "Other", version: 1 } as Agent;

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

/** Keeps one AgentEditor mounted and only swaps its `agent` prop, as the agent route does on navigation. */
function Host() {
  const [agent, setAgent] = React.useState<Agent>(AGENT_A);
  return (
    <>
      <button onClick={() => setAgent(AGENT_B)}>switch to B</button>
      <AgentEditor agent={agent} tab="evals" onTab={() => undefined} />
    </>
  );
}

describe("AgentEditor evals tab when the agent changes", () => {
  it("CR-17: does not show agent A's run progress or a blocked Run button on agent B", async () => {
    mockApi({
      "GET /agents/agent-1/eval-cases": { body: { dataset_version: 3, cases: [evalCase()] } },
      "GET /agents/agent-1/eval-runs": { body: [runSummary()] },
      "POST /agents/agent-1/eval-runs": { status: 202, body: runSummary({ id: "run-2", status: "queued", cases_finished: 0 }) },
      "GET /eval-runs/run-2": {
        body: { summary: runSummary({ id: "run-2", status: "running", cases_finished: 1 }), config: {}, results: [] },
      },
      "GET /agents/agent-2/eval-cases": { body: { dataset_version: 1, cases: [evalCase({ id: "case-b", agent_id: "agent-2", name: "other-case" })] } },
      "GET /agents/agent-2/eval-runs": { body: [runSummary({ id: "run-b", agent_id: "agent-2" })] },
      "GET /eval/dashboard": { body: { agents: [], recent_runs: [] } },
    });
    renderEval(<Host />);

    const runA = await screen.findByRole("button", { name: "Run all evals" });
    await waitFor(() => expect(runA).toBeEnabled());
    fireEvent.click(runA);
    // agent A shows its run in progress
    expect(await screen.findByText("Running 1 of 4 cases")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "switch to B" }));
    // agent B's own cases are loaded
    expect(await screen.findByText("other-case")).toBeInTheDocument();
    // A's progress does not leak into B's tab
    expect(screen.queryByText(/Running \d of 4 cases/)).not.toBeInTheDocument();
    // B can start its own run
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled();
  });
});
