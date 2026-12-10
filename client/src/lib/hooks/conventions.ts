/* hooks/conventions.ts — TanStack Query hooks for the Conventions Extractor (SPEC-20).
   The ONLY place components get convention data from (FUA-D1); cache updates live here (FUA-D3). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import { skillsKeys } from "./skills";
import type {
  ConventionBulkAction,
  ConventionCandidate,
  ConventionCandidatePatch,
  ConventionCandidatesResponse,
  ConventionSkillRequest,
  Skill,
} from "@devdigest/shared";

// ---- Query-key factory (FUA-D2) ----
export const conventionsKeys = {
  all: ["conventions"] as const,
  candidates: (repoId: string) => ["conventions", "candidates", repoId] as const,
};

/** Poll interval while the latest scan is running (SPEC-20 AC-9). */
export const CONVENTIONS_POLL_MS = 5000;

/** Candidates + latest scan state. Polls only while `scan.status === 'running'`. */
export function useConventionCandidates(
  repoId: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: conventionsKeys.candidates(repoId ?? ""),
    queryFn: () => api.get<ConventionCandidatesResponse>(`/repos/${repoId}/conventions/candidates`),
    enabled: !!repoId && enabled,
    refetchInterval: (query) => (query.state.data?.scan?.status === "running" ? CONVENTIONS_POLL_MS : false),
  });
}

/** Run (or re-run) a scan: exactly one POST per activation. */
export function useExtractConventions(repoId: string | null | undefined) {
  const qc = useQueryClient();
  const key = conventionsKeys.candidates(repoId ?? "");
  return useMutation({
    mutationFn: () => api.post<ConventionCandidatesResponse>(`/repos/${repoId}/conventions/extract`),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
    },
    onError: (err) => {
      // Another scan is running: re-fetch so the page switches to polling.
      if (err instanceof ApiError && err.code === "conventions_scan_running") {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

export interface UpdateCandidateInput {
  id: string;
  patch: ConventionCandidatePatch;
}

/** Accept / reject / undo / edit the rule of one candidate. */
export function useUpdateCandidate(repoId: string | null | undefined) {
  const qc = useQueryClient();
  const key = conventionsKeys.candidates(repoId ?? "");
  return useMutation({
    mutationFn: ({ id, patch }: UpdateCandidateInput) =>
      api.patch<ConventionCandidate>(`/repos/${repoId}/conventions/candidates/${id}`, patch),
    // A poll already in flight would overwrite the decision with older data.
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    onSuccess: (candidate) => {
      qc.setQueryData<ConventionCandidatesResponse>(key, (prev) =>
        prev
          ? { ...prev, candidates: prev.candidates.map((c) => (c.id === candidate.id ? candidate : c)) }
          : prev,
      );
    },
    // Whatever the outcome (also a 404: the candidate was replaced by a newer scan): re-read. The
    // refetch restarts what onMutate cancelled, replaces an answer that was in flight meanwhile and
    // resumes polling when the scan state changed. Not awaited: the decision is not delayed.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** Bulk decision over every pending (or accepted-in-no-skill) candidate. */
export function useBulkCandidates(repoId: string | null | undefined) {
  const qc = useQueryClient();
  const key = conventionsKeys.candidates(repoId ?? "");
  return useMutation({
    mutationFn: (action: ConventionBulkAction) =>
      api.post<ConventionCandidatesResponse>(`/repos/${repoId}/conventions/candidates/bulk`, { action }),
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
    },
    // Same as a single decision: restart the cancelled refetch and drop any older in-flight answer.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** Create one skill from accepted candidates; refreshes candidates and the skills list. */
export function useCreateConventionSkill(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: ConventionSkillRequest) => api.post<Skill>(`/repos/${repoId}/conventions/skills`, req),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: conventionsKeys.candidates(repoId ?? "") });
      return qc.invalidateQueries({ queryKey: skillsKeys.all });
    },
  });
}
