// Covers:
//   - cases, metrics of the latest done run and run history are shown; Run all evals starts a run
//   - a started run shows progress and is polled every 2 s until it finishes, then the run history refreshes
//   - an active run found on load is resumed (button disabled, progress shown)
//   - no cases: empty state and the run button is disabled
//   - missing API key (400 no_api_key) shows the provider and a link to the API Keys settings
//   - stale dashboard flag shows the stale banner
// The API boundary is a routed fetch mock. Timers are faked with a fixed system time; real time still
// advances (shouldAdvanceTime) so Testing Library polling works, and the 2 s poll is stepped explicitly.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";
import { evalCase, mockApi, NOW, renderEval, runSummary, type Routes } from "@/test/eval-harness";
import { EVAL_POLL_MS } from "@/lib/eval";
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

const dashboard = (stale = false) => ({ body: { agents: [{ agent_id: "agent-1", stale }], recent_runs: [] } });

function base(over: Routes = {}): Routes {
  return {
    "GET /agents/agent-1/eval-cases": { body: { dataset_version: 3, cases: [evalCase({ status: "pass" })] } },
    "GET /agents/agent-1/eval-runs": { body: [runSummary()] },
    "GET /eval/dashboard": dashboard(),
    ...over,
  };
}

describe("EvalsTab", () => {
  it("lists cases and the latest metrics", async () => {
    mockApi(base());
    renderEval(<EvalsTab agent={AGENT} />);
    // the case and its status are listed
    expect(await screen.findByText("off-by-one")).toBeInTheDocument();
    // dataset version and case count are shown in the run hint
    expect(await screen.findByText(/v2 · d3 · 1 case · at least 1 model call/)).toBeInTheDocument();
    // recall of the latest done run is shown as a percent
    expect(screen.getAllByText("75%").length).toBeGreaterThan(0);
    // no stale banner when the dashboard says fresh
    expect(screen.queryByText("Config or eval set changed since the last run")).not.toBeInTheDocument();
  });

  it("starts a run, polls it every 2 s and refreshes history when it finishes", async () => {
    let runPolls = 0;
    let listCalls = 0;
    const api = mockApi(
      base({
        "GET /agents/agent-1/eval-runs": () => {
          listCalls += 1;
          return { body: [runSummary()] };
        },
        "POST /agents/agent-1/eval-runs": { status: 202, body: runSummary({ id: "run-2", status: "queued", cases_finished: 0 }) },
        "GET /eval-runs/run-2": () => {
          runPolls += 1;
          const finished = runPolls >= 2;
          return {
            body: {
              summary: runSummary({
                id: "run-2",
                status: finished ? "done" : "running",
                cases_finished: finished ? 4 : 1,
              }),
              config: {},
              results: [],
            },
          };
        },
      }),
    );
    renderEval(<EvalsTab agent={AGENT} />);

    const run = await screen.findByRole("button", { name: "Run all evals" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);
    // the first poll shows progress
    expect(await screen.findByText("Running 1 of 4 cases")).toBeInTheDocument();
    // while a run is active a second one cannot be started
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();

    const listBefore = listCalls;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EVAL_POLL_MS);
    });
    // after one poll interval the run is read again and finishes
    await waitFor(() => expect(api.count("GET", "/eval-runs/run-2")).toBeGreaterThanOrEqual(2));
    // finishing refreshes the run history once
    await waitFor(() => expect(listCalls).toBeGreaterThan(listBefore));
    // and the progress text is gone
    await waitFor(() => expect(screen.queryByText(/Running \d of 4 cases/)).not.toBeInTheDocument());
  });

  it("resumes a run that is already active on load", async () => {
    mockApi(
      base({
        "GET /agents/agent-1/eval-runs": { body: [runSummary({ id: "run-3", status: "running", cases_finished: 2 })] },
        "GET /eval-runs/run-3": {
          body: { summary: runSummary({ id: "run-3", status: "running", cases_finished: 2 }), config: {}, results: [] },
        },
      }),
    );
    renderEval(<EvalsTab agent={AGENT} />);
    // progress of the running run is shown after a reload
    expect(await screen.findByText("Running 2 of 4 cases")).toBeInTheDocument();
    // and the run button is disabled
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
  });

  it("shows the empty state and disables Run when the agent has no cases", async () => {
    mockApi(base({ "GET /agents/agent-1/eval-cases": { body: { dataset_version: 0, cases: [] } }, "GET /agents/agent-1/eval-runs": { body: [] } }));
    renderEval(<EvalsTab agent={AGENT} />);
    // the empty state explains how to add cases
    expect(await screen.findByText("No eval cases yet")).toBeInTheDocument();
    // nothing to run
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
  });

  it("points to API Keys settings when the provider has no key", async () => {
    mockApi(
      base({
        "POST /agents/agent-1/eval-runs": {
          status: 400,
          body: { error: { code: "no_api_key", message: "No API key for openai", details: { provider: "openai" } } },
        },
      }),
    );
    renderEval(<EvalsTab agent={AGENT} />);
    const run = await screen.findByRole("button", { name: "Run all evals" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);
    // the error names the provider
    expect(await screen.findByText("No API key for openai")).toBeInTheDocument();
    // and links to where the key is set
    expect(screen.getByRole("link", { name: "Open Settings → API Keys" })).toHaveAttribute("href", "/settings/api-keys");
  });

  it("shows the stale banner with a Run action when the dashboard says stale", async () => {
    mockApi(base({ "GET /eval/dashboard": dashboard(true) }));
    renderEval(<EvalsTab agent={AGENT} />);
    // the config or dataset changed since the last done run
    expect(await screen.findByText("Config or eval set changed since the last run")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
  });
});
