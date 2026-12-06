import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockApi, briefFixture, apiError } from "@/test/brief-harness";
import { useGenerateBrief, usePrBrief } from "./brief";

afterEach(() => vi.unstubAllGlobals());

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const W = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { W, client };
}

describe("brief hooks", () => {
  it("reads the stored brief without any POST, and one generate call replaces the cached record", async () => {
    const api = mockApi({
      "GET /pulls/p1/brief": { body: { brief: null } },
      "POST /pulls/p1/brief": { body: { brief: briefFixture() } },
    });
    const { W } = wrapper();
    const { result } = renderHook(() => ({ q: usePrBrief("p1"), g: useGenerateBrief("p1") }), { wrapper: W });

    await waitFor(() => expect(result.current.q.data).toEqual({ brief: null }));
    expect(api.count("POST", "/pulls/p1/brief")).toBe(0);

    await act(async () => {
      await result.current.g.mutateAsync();
    });
    expect(api.count("POST", "/pulls/p1/brief")).toBe(1);
    await waitFor(() => expect(result.current.q.data?.brief?.summary).toBe("Adds rate limiting to public endpoints."));
    expect(api.count("GET", "/pulls/p1/brief")).toBe(1); // cache set directly, no refetch
  });

  it("leaves the cached brief untouched when generation fails", async () => {
    mockApi({
      "GET /pulls/p1/brief": { body: { brief: briefFixture() } },
      "POST /pulls/p1/brief": apiError("brief_model_failed"),
    });
    const { W } = wrapper();
    const { result } = renderHook(() => ({ q: usePrBrief("p1"), g: useGenerateBrief("p1") }), { wrapper: W });
    await waitFor(() => expect(result.current.q.data?.brief).not.toBeNull());

    await act(async () => {
      await result.current.g.mutateAsync().catch(() => {});
    });
    await waitFor(() => expect(result.current.g.isError).toBe(true));
    expect(result.current.q.data?.brief?.summary).toBe("Adds rate limiting to public endpoints.");
  });
});
