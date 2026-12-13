// Covers:
//   - CR-2: useEvalRunSync refreshes cases, run history and dashboard when a polled run goes active -> terminal
//   - CR-2: the first status seen is already terminal and the cached run list still shows the run active -> refresh
//   - CR-2: the first status seen is terminal and the cached list agrees (a plain revisit) -> no refresh
//   - an active status never refreshes anything
//   - CR-3: useUpdateAgent and useSetAgentSkills refresh the eval dashboard (its stale flag depends on them)
// The API boundary is a routed fetch mock; invalidateQueries is observed on the real QueryClient (the cache boundary).
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockApi, NOW, runSummary } from "@/test/eval-harness";
import { useSetAgentSkills, useUpdateAgent } from "./agents";
import { evalKeys, useEvalRunSync } from "./eval";

let client: QueryClient;
function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const keysInvalidated = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));

describe("useEvalRunSync (CR-2)", () => {
  it("refreshes cases, runs and dashboard when the run leaves running", () => {
    const spy = vi.spyOn(client, "invalidateQueries");
    const { rerender } = renderHook(({ s }) => useEvalRunSync("a1", s), { wrapper, initialProps: { s: "running" } });
    // while the run is active nothing is refreshed
    expect(spy).not.toHaveBeenCalled();
    rerender({ s: "done" });
    // the transition refreshes the three lists the run affects
    expect(keysInvalidated(spy)).toEqual(
      expect.arrayContaining([
        JSON.stringify(evalKeys.cases("a1")),
        JSON.stringify(evalKeys.runs("a1")),
        JSON.stringify(evalKeys.dashboard),
      ]),
    );
    // and only those
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("refreshes when the first status is terminal but the cached run list still shows the run active", () => {
    client.setQueryData(evalKeys.runs("a1"), [runSummary({ id: "r1", status: "running" })]);
    const spy = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useEvalRunSync("a1", "done"), { wrapper });
    // the run finished between polls, so the stale list is refreshed
    expect(keysInvalidated(spy)).toContain(JSON.stringify(evalKeys.runs("a1")));
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("does not refresh on a plain revisit of a finished run", () => {
    client.setQueryData(evalKeys.runs("a1"), [runSummary({ id: "r1", status: "done" })]);
    const spy = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useEvalRunSync("a1", "done"), { wrapper });
    // the list already agrees with the run, so no extra requests are made
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("agent mutations refresh the eval dashboard (CR-3)", () => {
  it("useUpdateAgent invalidates the dashboard", async () => {
    mockApi({ "PUT /agents/a1": { body: { id: "a1", name: "n", version: 2 } } });
    const spy = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useUpdateAgent(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: "a1", patch: { name: "n" } });
    });
    // a new agent version makes the dashboard's stale flag out of date
    await waitFor(() => expect(keysInvalidated(spy)).toContain(JSON.stringify(evalKeys.dashboard)));
  });

  it("useSetAgentSkills invalidates the dashboard", async () => {
    mockApi({ "POST /agents/a1/skills": { body: [] } });
    const spy = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useSetAgentSkills("a1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(["s1"]);
    });
    // linked skills are part of the version the dashboard compares against
    await waitFor(() => expect(keysInvalidated(spy)).toContain(JSON.stringify(evalKeys.dashboard)));
  });
});
