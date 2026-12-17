/* hooks/eval.ts — TanStack Query hooks for the Eval Pipeline (SPEC-22).
   The ONLY place components get eval data from (FUA-D1); cache updates live here (FUA-D3). */
"use client";

import React from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import { EVAL_POLL_MS, isActiveRunStatus } from "../eval";
import { reviewsKeys } from "./reviews";
import { multiAgentKeys } from "./multi-agent";
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseManualInput,
  EvalCaseScope,
  EvalCaseUpdate,
  EvalCasesResponse,
  EvalCompare,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
} from "@devdigest/shared";

// ---- Query-key factory (FUA-D2) ----
export const evalKeys = {
  all: ["eval"] as const,
  draft: (findingId: string, scope: EvalCaseScope) => ["eval", "draft", findingId, scope] as const,
  cases: (agentId: string) => ["eval", "cases", agentId] as const,
  case: (caseId: string) => ["eval", "case", caseId] as const,
  runs: (agentId: string) => ["eval", "runs", agentId] as const,
  run: (runId: string) => ["eval", "run", runId] as const,
  compare: (baseId: string, headId: string) => ["eval", "compare", baseId, headId] as const,
  dashboard: ["eval", "dashboard"] as const,
};

// ---- Reads ----

/** Draft of an eval case from a finding. Keeps the previous draft while another scope loads. */
export function useEvalDraft(findingId: string | null | undefined, scope: EvalCaseScope) {
  return useQuery({
    queryKey: evalKeys.draft(findingId ?? "", scope),
    queryFn: () => api.get<EvalCaseDraft>(`/findings/${findingId}/eval-case-draft?scope=${scope}`),
    enabled: !!findingId,
    placeholderData: keepPreviousData,
    // A draft is a snapshot of the PR head: never reuse an old one.
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
}

/** Cases of an agent + dataset version. */
export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(agentId ?? ""),
    queryFn: () => api.get<EvalCasesResponse>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

/** One case (the finding card resolves the agent of "In eval set" through it). */
export function useEvalCase(caseId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.case(caseId ?? ""),
    queryFn: () => api.get<EvalCase>(`/eval-cases/${caseId}`),
    enabled: !!caseId,
  });
}

/** Run history of an agent, newest first. */
export function useEvalRuns(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.runs(agentId ?? ""),
    queryFn: () => api.get<EvalRunSummary[]>(`/agents/${agentId}/eval-runs`),
    enabled: !!agentId,
  });
}

/** One run with per-case results. Polls every 2 s while the run is queued or running. */
export function useEvalRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.run(runId ?? ""),
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (query) => (isActiveRunStatus(query.state.data?.summary.status) ? EVAL_POLL_MS : false),
  });
}

/** Server-computed comparison of two runs (no model call). */
export function useEvalCompare(baseId: string | null | undefined, headId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.compare(baseId ?? "", headId ?? ""),
    queryFn: () => api.get<EvalCompare>(`/eval-runs/compare?base=${baseId}&head=${headId}`),
    enabled: !!baseId && !!headId,
  });
}

/** Latest run per agent + recent runs of all agents. */
export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard,
    queryFn: () => api.get<EvalDashboard>("/eval/dashboard"),
  });
}

// ---- Mutations ----

export interface CreateEvalCaseInput {
  agentId: string;
  input: EvalCaseInput;
}

/** Save a draft as an eval case of the chosen agent; the finding card and the lists refresh. */
export function useCreateEvalCase(prId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, input }: CreateEvalCaseInput) =>
      api.post<EvalCase>(`/agents/${agentId}/eval-cases`, input),
    onSettled: (_data, _err, vars) => {
      void qc.invalidateQueries({ queryKey: evalKeys.cases(vars.agentId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
      void qc.invalidateQueries({ queryKey: multiAgentKeys.all });
      if (prId) void qc.invalidateQueries({ queryKey: reviewsKeys.pull(prId) });
    },
  });
}

/** Case Editor: save a hand-written case (pasted diff, no source finding) to an agent's set. */
export function useCreateManualEvalCase(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EvalCaseManualInput) => api.post<EvalCase>(`/agents/${agentId}/eval-cases/manual`, input),
    onSettled: () => {
      if (agentId) void qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export interface UpdateEvalCaseInput {
  caseId: string;
  patch: EvalCaseUpdate;
}

/** Edit name, notes and expectations of a case (the input stays frozen). */
export function useUpdateEvalCase(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caseId, patch }: UpdateEvalCaseInput) => api.put<EvalCase>(`/eval-cases/${caseId}`, patch),
    onSettled: (_data, _err, vars) => {
      if (agentId) void qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      void qc.invalidateQueries({ queryKey: evalKeys.case(vars.caseId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

/** Delete a case; past runs keep their copy. */
export function useDeleteEvalCase(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (caseId: string) => api.del<void>(`/eval-cases/${caseId}`),
    onSettled: (_data, _err, caseId) => {
      if (agentId) void qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      qc.removeQueries({ queryKey: evalKeys.case(caseId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
      void qc.invalidateQueries({ queryKey: reviewsKeys.all });
    },
  });
}

export interface StartEvalRunResult {
  runId: string;
  /** `true` when the server refused a second run (409) and this is the run already going. */
  alreadyActive: boolean;
}

/** Start a run over the whole set. A 409 `eval_run_active` resolves to the active run's id. */
export function useStartEvalRun(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<StartEvalRunResult> => {
      try {
        const run = await api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`);
        return { runId: run.id, alreadyActive: false };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === "eval_run_active") {
          const id = (err.details as { id?: string | null } | undefined)?.id;
          if (id) return { runId: id, alreadyActive: true };
        }
        throw err;
      }
    },
    onSettled: () => {
      if (agentId) void qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

export interface StartAllEvalRunsResult {
  started: number;
  /** Agents that already had a run going (409 eval_run_active). */
  active: number;
  failed: { agentId: string; message: string }[];
}

/** Dashboard "Run all agents": start one run per agent, one request after another (rate limit friendly). */
export function useStartAllEvalRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (agentIds: string[]): Promise<StartAllEvalRunsResult> => {
      const out: StartAllEvalRunsResult = { started: 0, active: 0, failed: [] };
      for (const agentId of agentIds) {
        try {
          await api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`);
          out.started++;
        } catch (err) {
          if (err instanceof ApiError && err.status === 409 && err.code === "eval_run_active") out.active++;
          else out.failed.push({ agentId, message: err instanceof Error ? err.message : String(err) });
        }
      }
      return out;
    },
    onSettled: (_d, _e, agentIds) => {
      for (const id of agentIds) void qc.invalidateQueries({ queryKey: evalKeys.runs(id) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
  });
}

/**
 * Refresh the case list, the run history and the dashboard once a polled run leaves
 * `queued`/`running` (SPEC-22 AC-26). Fires on the transition; on first sight of an
 * already finished run it fires only when the cached run list still shows an active run
 * (the run finished between polls), so a plain revisit does not refetch.
 */
export function useEvalRunSync(agentId: string | null | undefined, status: string | null | undefined) {
  const qc = useQueryClient();
  const previous = React.useRef<string | null | undefined>(undefined);
  React.useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (!agentId || !status || isActiveRunStatus(status)) return;
    const transitioned = isActiveRunStatus(was);
    const listStale =
      was === undefined &&
      (qc.getQueryData<EvalRunSummary[]>(evalKeys.runs(agentId)) ?? []).some((r) => isActiveRunStatus(r.status));
    if (!transitioned && !listStale) return;
    void qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
    void qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
    void qc.invalidateQueries({ queryKey: evalKeys.dashboard });
  }, [qc, agentId, status]);
}
