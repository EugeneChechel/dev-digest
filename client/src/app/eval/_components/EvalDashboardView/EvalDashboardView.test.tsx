// Covers:
//   - one row per agent with last run, recall / precision / citation as percents and n/a when unknown
//   - a Stale badge on agents whose config or eval set changed since the last done run
//   - Enter on a row opens that agent's Evals tab
//   - recent runs of all agents are listed
//   - no eval data: empty state; failed load: error with Retry
//   - Run all agents starts one run per agent that has cases and no run in progress
// The API boundary is a routed fetch mock; next/navigation is the router boundary.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { EvalDashboard } from "@devdigest/shared";
import { mockApi, renderEval, runSummary } from "@/test/eval-harness";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/eval",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

import { EvalDashboardView } from "./EvalDashboardView";

afterEach(() => {
  cleanup();
  push.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function row(over: Record<string, unknown> = {}) {
  const latest = runSummary();
  return {
    agent_id: "agent-1",
    name: "Reviewer",
    provider: "openai",
    model: "gpt-4.1",
    case_count: 4,
    dataset_version: 3,
    latest_run: latest,
    latest_done_run: latest,
    stale: false,
    ...over,
  };
}

const dashboard = (over: Partial<EvalDashboard> = {}): { body: EvalDashboard } => ({
  body: {
    agents: [
      row(),
      row({
        agent_id: "agent-2",
        name: "Security",
        stale: true,
        latest_run: null,
        latest_done_run: null,
      }),
    ],
    recent_runs: [runSummary({ id: "run-9", agent_name: "Reviewer", recall: null })],
    ...over,
  } as EvalDashboard,
});

describe("EvalDashboardView", () => {
  it("shows agents with metrics, the Stale badge, never-run agents and recent runs", async () => {
    mockApi({ "GET /eval/dashboard": dashboard() });
    renderEval(<EvalDashboardView />);

    const reviewer = await screen.findByRole("row", { name: "Open Evals of Reviewer" });
    // metrics of the last done run are percents
    expect(within(reviewer).getByText("75%")).toBeInTheDocument();
    expect(within(reviewer).getAllByText("100%")).toHaveLength(2);
    // an agent that never ran has no metrics and says so
    const security = screen.getByRole("row", { name: "Open Evals of Security" });
    expect(within(security).getByText("Never run")).toBeInTheDocument();
    expect(within(security).getAllByText("n/a")).toHaveLength(3);
    // only the stale agent carries the badge
    expect(within(security).getByText("Stale")).toBeInTheDocument();
    expect(within(reviewer).queryByText("Stale")).not.toBeInTheDocument();
    // recent runs of all agents are listed below
    expect(screen.getByRole("heading", { name: "Recent eval runs · all agents" })).toBeInTheDocument();
  });

  it("opens the agent's Evals tab with Enter on a row", async () => {
    mockApi({ "GET /eval/dashboard": dashboard() });
    renderEval(<EvalDashboardView />);
    const reviewer = await screen.findByRole("row", { name: "Open Evals of Reviewer" });
    fireEvent.keyDown(reviewer, { key: "Enter" });
    // keyboard users reach the Evals tab like mouse users
    expect(push).toHaveBeenCalledWith("/agents/agent-1?tab=evals");
  });

  it("shows the empty state when no agent has eval data", async () => {
    mockApi({ "GET /eval/dashboard": dashboard({ agents: [], recent_runs: [] }) });
    renderEval(<EvalDashboardView />);
    // the empty state tells how to start
    expect(await screen.findByText("No eval runs yet")).toBeInTheDocument();
  });

  it("shows a load error with Retry", async () => {
    mockApi({ "GET /eval/dashboard": { status: 500, body: { error: { code: "x", message: "boom" } } } });
    renderEval(<EvalDashboardView />);
    // the user can retry a failed load
    expect(await screen.findByText("Could not load the eval dashboard.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("Run all agents starts a run for every agent with cases and none in progress", async () => {
    const api = mockApi({
      "GET /eval/dashboard": dashboard({
        agents: [
          row(),
          row({ agent_id: "agent-2", name: "Empty", case_count: 0, latest_run: null, latest_done_run: null }),
          row({ agent_id: "agent-3", name: "Busy", latest_run: runSummary({ status: "running" }) }),
        ] as EvalDashboard["agents"],
      }),
      "POST /agents/agent-1/eval-runs": { status: 202, body: runSummary({ id: "run-new", status: "queued" }) },
    });
    renderEval(<EvalDashboardView />);

    const button = await screen.findByRole("button", { name: "Run all agents (1)" });
    fireEvent.click(button);
    // only the agent with cases and no active run is started
    await waitFor(() => expect(api.count("POST", "/agents/agent-1/eval-runs")).toBe(1));
    expect(api.count("POST", "/agents/agent-2/eval-runs")).toBe(0);
    expect(api.count("POST", "/agents/agent-3/eval-runs")).toBe(0);
  });

  it("disables Run all agents when no agent has cases", async () => {
    mockApi({
      "GET /eval/dashboard": dashboard({
        agents: [row({ case_count: 0, latest_run: null, latest_done_run: null })] as EvalDashboard["agents"],
        recent_runs: [],
      }),
    });
    renderEval(<EvalDashboardView />);
    // nothing to run yet
    expect(await screen.findByRole("button", { name: "Run all agents (0)" })).toBeDisabled();
  });
});
