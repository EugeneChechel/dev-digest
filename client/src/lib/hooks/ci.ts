/* hooks/ci.ts — TanStack Query hooks for Export to CI (M6-export-to-ci).
   The ONLY place components get CI data from (FUA-D1); cache updates live here (FUA-D3). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  CiExport,
  CiExportInputBody,
  CiInstallation,
  CiPreview,
  CiPreviewInputBody,
  CiRefreshResult,
  CiRun,
} from "@devdigest/shared";

// ---- Query-key factory (FUA-D2) ----
export const ciKeys = {
  all: ["ci"] as const,
  /** Prefix of every installations query (any agent). */
  installationsAll: ["ci", "installations"] as const,
  /** Prefix of every runs query (any agent). */
  runsAll: ["ci", "runs"] as const,
  installations: (agentId: string | undefined) => ["ci", "installations", agentId ?? "all"] as const,
  runs: (agentId: string | undefined) => ["ci", "runs", agentId ?? "all"] as const,
  preview: (agentId: string, input: CiPreviewInputBody) => ["ci", "preview", agentId, input] as const,
  refresh: ["ci", "refresh"] as const,
};

/** Files the export would create. A POST, but a pure read: no GitHub or model call. */
export function useCiPreview(agentId: string, input: CiPreviewInputBody, enabled: boolean) {
  return useQuery({
    queryKey: ciKeys.preview(agentId, input),
    queryFn: () => api.post<CiPreview>(`/agents/${agentId}/export-ci/preview`, input),
    enabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useCiInstallations(agentId: string) {
  return useQuery({
    queryKey: ciKeys.installations(agentId),
    queryFn: () => api.get<CiInstallation[]>(`/ci/installations?agent_id=${encodeURIComponent(agentId)}`),
  });
}

/** Stored CI runs (up to 100); `agentId` narrows them to one agent. */
export function useCiRuns(agentId?: string) {
  return useQuery({
    queryKey: ciKeys.runs(agentId),
    queryFn: () => api.get<CiRun[]>(agentId ? `/ci/runs?agent_id=${encodeURIComponent(agentId)}` : "/ci/runs"),
  });
}

/** Opens the PR. Installations change, so they are refetched. */
export function useExportToCi(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ciKeys.installationsAll }),
  });
}

/** Downloads the files as a zip (`action: files`). */
export function useDownloadCiZip(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.postBlob(`/agents/${agentId}/export-ci`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ciKeys.installationsAll }),
  });
}

/**
 * Pulls finished runs from GitHub, then refreshes the stored lists. A query (not a mutation) with
 * `refetchOnMount: 'always'`, so StrictMode's second mount does not send a second POST; the
 * Refresh button is `refetch`.
 */
export function useCiRefresh() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ciKeys.refresh,
    queryFn: async () => {
      const result = await api.post<CiRefreshResult>("/ci/refresh");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ciKeys.runsAll }),
        qc.invalidateQueries({ queryKey: ciKeys.installationsAll }),
      ]);
      return result;
    },
    refetchOnMount: "always",
    retry: false,
    staleTime: 0,
  });
}
