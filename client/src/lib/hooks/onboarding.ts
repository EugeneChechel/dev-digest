/* hooks/onboarding.ts — TanStack Query hooks for the onboarding tour (M5).
   The ONLY place components get tour data from (FUA-D1). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { OnboardingGenerateResponse, OnboardingResponse } from "@devdigest/shared";

// ---- Query-key factory (FUA-D2) ----
export const onboardingKeys = {
  all: ["onboarding"] as const,
  tour: (repoId: string) => ["onboarding", repoId] as const,
};

/** Poll interval while a generation is running. */
export const ONBOARDING_POLL_MS = 2000;

/** The repo's tour, its staleness and generation state. Polls only while `generating`. */
export function useOnboardingTour(
  repoId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: onboardingKeys.tour(repoId ?? ""),
    queryFn: () => api.get<OnboardingResponse>(`/repos/${repoId}/onboarding`),
    enabled: !!repoId && enabled,
    refetchInterval: (query) =>
      query.state.data?.generation.state === "generating" ? ONBOARDING_POLL_MS : false,
  });
}

/** Start (or restart) generation; the cache is updated here, never in components (FUA-D3). */
export function useGenerateOnboarding(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<OnboardingGenerateResponse>(`/repos/${repoId}/onboarding`),
    onSuccess: (data) => {
      const key = onboardingKeys.tour(repoId ?? "");
      qc.setQueryData<OnboardingResponse>(key, (prev) =>
        prev ? { ...prev, generation: data.generation } : prev,
      );
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}
