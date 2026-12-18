/* hooks/multi-agent.ts — TanStack Query hooks for Multi-Agent Review (SPEC-24).
   The ONLY place components get multi-agent data from (FUA-D1); cache updates live here (FUA-D3). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { AgentRunEstimate, MultiAgentRun, MultiAgentRunSummary } from "@devdigest/shared";

/** Refresh period of a running multi-agent run (ms). */
export const MULTI_AGENT_POLL_MS = 4000;

// ---- Query-key factory (FUA-D2) ----
export const multiAgentKeys = {
  all: ["multi-agent"] as const,
  run: (id: string) => ["multi-agent", "run", id] as const,
  pull: (prId: string) => ["multi-agent", "pull", prId] as const,
  repo: (repoId: string) => ["multi-agent", "repo", repoId] as const,
  estimates: ["multi-agent", "estimates"] as const,
};

// ---- Queries ----

/** One multi-agent run with its columns and conflicts. Polls every 4 s while it is `running`. */
export function useMultiAgentRun(id: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.run(id ?? ""),
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === "running" ? MULTI_AGENT_POLL_MS : false),
  });
}

/** The 5 newest multi-agent runs of a PR. */
export function usePullMultiAgentRuns(prId: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.pull(prId ?? ""),
    queryFn: () => api.get<MultiAgentRunSummary[]>(`/pulls/${prId}/multi-agent-runs`),
    enabled: !!prId,
  });
}

/** The 10 newest multi-agent runs across a repo's PRs, each with its PR number and title. */
export function useRepoMultiAgentRuns(repoId: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.repo(repoId ?? ""),
    queryFn: () => api.get<MultiAgentRunSummary[]>(`/repos/${repoId}/multi-agent-runs`),
    enabled: !!repoId,
    refetchInterval: (query) => (query.state.data?.some((r) => r.status === "running") ? MULTI_AGENT_POLL_MS : false),
  });
}

/** Typical duration and cost per agent from its past runs (no model call). */
export function useRunEstimates() {
  return useQuery({
    queryKey: multiAgentKeys.estimates,
    queryFn: () => api.get<AgentRunEstimate[]>("/agents/run-estimates"),
  });
}

// ---- Mutations ----

/** Cancel runs (one column, or every running one); all multi-agent views refresh. */
export function useCancelRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (runIds: string[]) => {
      await Promise.all(runIds.map((id) => api.post<{ ok: boolean }>(`/runs/${id}/cancel`)));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: multiAgentKeys.all });
    },
  });
}
