/* EvalsTab — Agent editor ?tab=evals (SPEC-22): eval cases, run controls with progress, metric
   cards with deltas, metric trend, stale banner and run history with Compare. Data comes from lib/hooks/eval. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { isActiveRunStatus } from "@/lib/eval";
import {
  useEvalCases,
  useEvalDashboard,
  useEvalRun,
  useEvalRunSync,
  useEvalRuns,
  useStartEvalRun,
} from "@/lib/hooks/eval";
import { EvalCaseList } from "./_components/EvalCaseList";
import { EvalMetricCards } from "./_components/EvalMetricCards";
import { EvalRunControls } from "./_components/EvalRunControls";
import { EvalRunHistory } from "./_components/EvalRunHistory";
import { EvalTrendChart } from "./_components/EvalTrendChart";
import { StaleBanner } from "./_components/StaleBanner";
import { activeRunOf, doneRuns, isStaleFor, metricDeltas } from "./helpers";

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("eval");
  const cases = useEvalCases(agent.id);
  const runs = useEvalRuns(agent.id);
  const dashboard = useEvalDashboard();
  const start = useStartEvalRun(agent.id);
  const [startedId, setStartedId] = React.useState<string | null>(null);

  const runList = React.useMemo(() => runs.data ?? [], [runs.data]);
  const listActive = activeRunOf(runList);
  // The run list is the source of truth after a reload; `startedId` covers the gap right after Start.
  const trackedId = listActive?.id ?? startedId;
  const detail = useEvalRun(trackedId);
  const detailSummary = detail.data?.summary ?? null;
  useEvalRunSync(agent.id, detailSummary?.status);

  const active = detailSummary
    ? isActiveRunStatus(detailSummary.status)
      ? detailSummary
      : null
    : listActive;

  if (cases.isLoading || runs.isLoading) {
    return (
      <div className="flex max-w-[960px] flex-col gap-3" role="status" aria-busy="true" aria-label={t("common.loading")}>
        <Skeleton height={24} width={200} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </div>
    );
  }
  if (cases.isError || runs.isError || !cases.data) {
    return (
      <ErrorState
        body={t("evalsTab.loadError")}
        onRetry={() => {
          void cases.refetch();
          void runs.refetch();
        }}
      />
    );
  }

  const done = doneRuns(runList);
  const newest = [...runList].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
  const failed = newest?.status === "failed" ? newest : null;
  const busy = start.isPending || !!active;
  const caseCount = cases.data.cases.length;

  const run = () => {
    if (busy || caseCount === 0) return;
    start.mutate(undefined, { onSuccess: (res) => setStartedId(res.runId) });
  };

  return (
    <div className="flex max-w-[960px] flex-col gap-5">
      {isStaleFor(dashboard.data, agent.id) && !active && <StaleBanner onRun={run} disabled={busy || caseCount === 0} />}
      <EvalRunControls
        agentVersion={agent.version}
        datasetVersion={cases.data.dataset_version}
        caseCount={caseCount}
        active={active}
        failed={failed}
        starting={start.isPending}
        startError={start.error}
        onRun={run}
      />
      <EvalMetricCards latest={done[0] ?? null} deltas={metricDeltas(done[0] ?? null, done[1] ?? null)} />
      <EvalTrendChart runs={runList} />
      <EvalCaseList agentId={agent.id} datasetVersion={cases.data.dataset_version} cases={cases.data.cases} />
      <EvalRunHistory runs={runList} />
    </div>
  );
}
