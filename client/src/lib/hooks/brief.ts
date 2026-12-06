/* hooks/brief.ts — TanStack Query hooks for a PR's brief (M5).
   The ONLY place components get brief data from (FUA-D1). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrBriefResponse } from "@devdigest/shared";

// ---- Query-key factory (FUA-D2) ----
export const briefKeys = {
  all: ["brief"] as const,
  pull: (prId: string) => ["brief", prId] as const,
};

// ---- Queries ----
/** Stored brief of a PR (GET never triggers a model call, no polling). */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.pull(prId ?? ""),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

// ---- Mutations: cache updates live HERE, never in components (FUA-D3) ----
/** Generate (or regenerate) the brief; the fresh record replaces the cached one. A failure leaves the cache untouched. */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onSuccess: (data) => qc.setQueryData(briefKeys.pull(prId ?? ""), data),
  });
}
