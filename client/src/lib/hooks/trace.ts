/* hooks/trace.ts — A5 Run Trace. GET /runs/:id/trace returns the ENTIRE
   trace of one run as a single document (config + stats + prompt_assembly +
   tool_calls[] + raw_output + memory_pulled[] + full log). Registered by A2;
   A5 enriches the document it returns. Live events stream via useRunEvents
   (hooks/reviews.ts) — the drawer combines both. */
"use client";

import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type { RunTrace } from "@devdigest/shared";

/** Delay between asks while a settled run's trace is not written yet (ms). */
export const TRACE_RETRY_MS = 4000;
/** Asks after the first 404, per opening of the sidebar. */
export const TRACE_MAX_RETRIES = 15;

const traceKey = (runId: string | null | undefined) => ["run-trace", runId] as const;

/**
 * The stored trace of a run. A 404 means "not written yet" (the run just settled): ask again
 * every 4 s, at most 15 times per mount; any other error is not retried.
 */
export function useRunTrace(runId: string | null | undefined, enabled = true) {
  const qc = useQueryClient();
  // The cached error count survives a close/open; count only the errors of this opening.
  const baseline = React.useRef(qc.getQueryState(traceKey(runId))?.errorUpdateCount ?? 0);
  return useQuery({
    queryKey: traceKey(runId),
    queryFn: () => api.get<RunTrace>(`/runs/${runId}/trace`),
    enabled: !!runId && enabled,
    retry: false,
    refetchInterval: (query) => {
      const err = query.state.error;
      const notYet = err instanceof ApiError && err.status === 404;
      return notYet && query.state.errorUpdateCount - baseline.current <= TRACE_MAX_RETRIES
        ? TRACE_RETRY_MS
        : false;
    },
  });
}
