// Covers:
//   - useStartEvalRun: a started run resolves to its id; a 409 eval_run_active resolves to the already active run
//   - useStartEvalRun: any other error (no key) is rethrown to the caller
//   - useEvalRun polls every 2 s while the run is queued or running and stops when it is done
// The API boundary is a routed fetch mock. Timers are faked with a fixed system time.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "../api";
import { EVAL_POLL_MS } from "../eval";
import { mockApi, NOW, runSummary } from "@/test/eval-harness";
import { useEvalRun, useStartEvalRun } from "./eval";

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useStartEvalRun", () => {
  it("resolves to the new run id", async () => {
    mockApi({ "POST /agents/a1/eval-runs": { status: 202, body: runSummary({ id: "run-new", status: "queued" }) } });
    const { result } = renderHook(() => useStartEvalRun("a1"), { wrapper });
    let started: unknown;
    await act(async () => {
      started = await result.current.mutateAsync();
    });
    // the tab starts polling the new run
    expect(started).toEqual({ runId: "run-new", alreadyActive: false });
  });

  it("resolves a 409 eval_run_active to the run that is already going", async () => {
    mockApi({
      "POST /agents/a1/eval-runs": {
        status: 409,
        body: { error: { code: "eval_run_active", message: "active", details: { id: "run-old" } } },
      },
    });
    const { result } = renderHook(() => useStartEvalRun("a1"), { wrapper });
    let started: unknown;
    await act(async () => {
      started = await result.current.mutateAsync();
    });
    // a second click joins the active run instead of failing
    expect(started).toEqual({ runId: "run-old", alreadyActive: true });
  });

  it("rethrows other API errors such as a missing key", async () => {
    mockApi({
      "POST /agents/a1/eval-runs": {
        status: 400,
        body: { error: { code: "no_api_key", message: "No API key", details: { provider: "openai" } } },
      },
    });
    const { result } = renderHook(() => useStartEvalRun("a1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });
    // the caller sees the typed error and can show the provider
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError));
    expect((result.current.error as ApiError).code).toBe("no_api_key");
  });
});

describe("useEvalRun", () => {
  it("polls while the run is active and stops once it is done", async () => {
    let polls = 0;
    const api = mockApi({
      "GET /eval-runs/r1": () => {
        polls += 1;
        return { body: { summary: runSummary({ id: "r1", status: polls < 2 ? "running" : "done" }), config: {}, results: [] } };
      },
    });
    const { result } = renderHook(() => useEvalRun("r1"), { wrapper });
    await waitFor(() => expect(result.current.data?.summary.status).toBe("running"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EVAL_POLL_MS);
    });
    // one interval later the finished run is read
    await waitFor(() => expect(result.current.data?.summary.status).toBe("done"));
    const reads = api.count("GET", "/eval-runs/r1");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EVAL_POLL_MS * 3);
    });
    // a done run is not polled again
    expect(api.count("GET", "/eval-runs/r1")).toBe(reads);
  });
});
