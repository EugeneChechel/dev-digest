/* Onboarding hooks (SPEC-16 AC-13, AC-16…AC-18, NFR-1, NFR-2): polling only while generating,
   POST only from the mutation. Real timers; the fetch boundary is mocked. */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockApi } from "@/test/blast-harness";
import { responseFixture } from "@/test/onboarding-harness";
import { useGenerateOnboarding, useOnboardingTour } from "./onboarding";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe("onboarding hooks", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("polls about every 2 s while generating and stops once idle", async () => {
    let state: "generating" | "idle" = "generating";
    const api = mockApi({
      "GET /repos/r1/onboarding": () => ({
        body: responseFixture({ generation: { state, started_at: "x", reasons: [] } }),
      }),
    });
    renderHook(() => useOnboardingTour("r1"), { wrapper });
    await waitFor(() => expect(api.count("GET", "/repos/r1/onboarding")).toBe(1));
    await waitFor(() => expect(api.count("GET", "/repos/r1/onboarding")).toBeGreaterThanOrEqual(2), { timeout: 4000 });
    state = "idle";
    await waitFor(() => expect(api.count("GET", "/repos/r1/onboarding")).toBeGreaterThanOrEqual(3), { timeout: 4000 });
    const settled = api.count("GET", "/repos/r1/onboarding");
    await new Promise((r) => setTimeout(r, 2500));
    expect(api.count("GET", "/repos/r1/onboarding")).toBe(settled); // no polling while idle
  }, 15000);

  it("an idle tour is fetched once and never POSTs; only the mutation POSTs; a disabled query sends nothing", async () => {
    const api = mockApi({
      "GET /repos/r1/onboarding": { body: responseFixture() },
      "POST /repos/r1/onboarding": { status: 202, body: { generation: { state: "generating", started_at: "x", reasons: [] } } },
    });
    const { result } = renderHook(() => ({ q: useOnboardingTour("r1"), g: useGenerateOnboarding("r1") }), { wrapper });
    await waitFor(() => expect(result.current.q.isSuccess).toBe(true));
    expect(api.count("POST", "/repos/r1/onboarding")).toBe(0);
    await act(async () => {
      result.current.g.mutate();
    });
    await waitFor(() => expect(api.count("POST", "/repos/r1/onboarding")).toBe(1));

    const off = mockApi({});
    renderHook(() => useOnboardingTour("_", { enabled: false }), { wrapper });
    await new Promise((r) => setTimeout(r, 100));
    expect(off.calls).toHaveLength(0);
  });
});
