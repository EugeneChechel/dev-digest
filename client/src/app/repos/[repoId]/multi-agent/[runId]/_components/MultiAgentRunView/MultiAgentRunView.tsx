/* /repos/:repoId/multi-agent/:runId — Multi-Agent Review result (SPEC-24). One run, one query
   (polled every 4 s while running); the view, the chosen agent and the open trace live in the URL
   (?view=columns|tabs&agent=<run_id>&trace=<run_id>). Columns and Tabs + detail are two renderings
   of the same data. The trace opens in the same RunTraceDrawer as on the PR page. */
"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import RunTraceDrawer from "@/components/run-trace-drawer";
import { ApiError } from "@/lib/api";
import { formatDuration, formatUsd } from "@/lib/format";
import { usePullDetail } from "@/lib/hooks/core";
import { useCancelRuns, useMultiAgentRun } from "@/lib/hooks/multi-agent";
import { useActiveRepo } from "@/lib/repo-context";
import { ColumnsView } from "./_components/ColumnsView";
import { DisagreementsBlock } from "./_components/DisagreementsBlock";
import { TabsView } from "./_components/TabsView";
import { PARAM_AGENT, PARAM_TRACE, PARAM_VIEW, VIEWS } from "./constants";
import { parseView, patchSearch, resolveAgent, resolveTrace, runningColumns } from "./helpers";
import { useNow } from "./use-now";
import { useErrorToasts, useStatusAnnouncement } from "./use-run-notices";

export function MultiAgentRunView({ repoId, runId }: { repoId: string; runId: string }) {
  const t = useTranslations("runs");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { repos } = useActiveRepo();
  const query = useMultiAgentRun(runId);
  const run = query.data;
  // The PR number and title come from the PR; the page works without them until they load.
  const { data: pr } = usePullDetail(run?.pr_id);
  const cancel = useCancelRuns();

  const columns = run?.columns;
  const running = columns ? runningColumns(columns) : [];
  const now = useNow(running.length > 0);
  const announcement = useStatusAnnouncement(columns, (c) =>
    t("page.announce", { agent: c.agent_name, status: t(`page.status.${c.status}`) }),
  );
  useErrorToasts(columns);

  // Finding the disagreement block asked to open in Tabs + detail (not shareable, so not in the URL).
  const [expandedFindingId, setExpandedFindingId] = React.useState<string | null>(null);
  const view = parseView(search.get(PARAM_VIEW));
  const setParams = (patch: Record<string, string | null>) => {
    const qs = patchSearch(new URLSearchParams(search.toString()), patch);
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const openTrace = (id: string) => setParams({ [PARAM_TRACE]: id });

  const prNumber = pr?.number ?? run?.pr_number ?? null;
  const crumb = [
    { label: t("page.crumb"), href: `/repos/${repoId}/multi-agent` },
    ...(prNumber != null ? [{ label: `#${prNumber}`, mono: true }] : []),
  ];
  const configureHref = `/repos/${repoId}/multi-agent${prNumber != null ? `?pr=${prNumber}` : ""}`;

  if (query.isLoading) {
    return (
      <AppShell crumb={crumb}>
        <div className="flex flex-col gap-4 px-7 py-6" aria-busy="true" aria-label={t("page.loading")}>
          <Skeleton height={28} width={360} />
          <Skeleton height={220} />
        </div>
      </AppShell>
    );
  }

  // Keep the last data on screen when a refresh fails; the error state is for "no data yet".
  if (!run) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <AppShell crumb={crumb}>
        {notFound ? (
          <div className="flex flex-col items-center">
            <EmptyState icon="Cpu" title={t("page.notFound.title")} body={t("page.notFound.body")} />
            <Link href={configureHref} className="text-sm font-semibold text-accent-text hover:underline">
              {t("page.notFound.cta")}
            </Link>
          </div>
        ) : (
          <ErrorState
            title={t("page.loadError.title")}
            body={query.error instanceof Error ? query.error.message : undefined}
            onRetry={() => void query.refetch()}
          />
        )}
      </AppShell>
    );
  }

  const agent = resolveAgent(run.columns, search.get(PARAM_AGENT));
  const traceColumn = resolveTrace(run.columns, search.get(PARAM_TRACE));
  const repoFullName = repos.find((r) => r.id === repoId)?.full_name ?? null;
  const cost = formatUsd(run.total_cost_usd);
  const summary = t("page.summary", {
    count: run.agent_count,
    duration: formatDuration(run.total_duration_ms),
    cost: run.cost_incomplete ? t("page.totalCostIncomplete", { cost }) : t("page.totalCost", { cost }),
  });

  return (
    <AppShell crumb={crumb}>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <div className="flex items-center gap-3 px-7 pb-1 pt-4">
        <Link
          href={configureHref}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary"
        >
          <Icon.Settings size={14} />
          {t("page.configureRun")}
        </Link>
        <h1 className="text-xl font-bold tracking-tight">{t("page.title")}</h1>
        <div
          role="group"
          aria-label={t("page.viewSwitch")}
          className="ml-auto flex gap-0.5 rounded-md border border-border bg-bg-surface p-0.5"
        >
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setParams({ [PARAM_VIEW]: v === "columns" ? null : v })}
              className={`cursor-pointer rounded px-3 py-1 text-[11.5px] font-semibold ${
                view === v ? "bg-bg-elevated text-text-primary" : "bg-transparent text-text-muted"
              }`}
            >
              {t(`page.view.${v}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-border px-7 py-3.5 text-[12.5px] text-text-secondary">
        {prNumber != null && <span className="mono text-text-muted">#{prNumber}</span>}
        {pr?.title && <span className="min-w-0 truncate font-semibold text-text-primary">{pr.title}</span>}
        {running.length >= 2 && (
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(running.map((c) => c.run_id))}
            className="ml-auto cursor-pointer rounded-md border border-border-strong bg-transparent px-3 py-1 text-[12.5px] font-medium text-text-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t("page.cancelAll")}
          </button>
        )}
        <span className={`${running.length >= 2 ? "" : "ml-auto "}inline-flex items-center gap-1.5`}>
          <Icon.Cpu size={14} className="text-accent" />
          {summary}
        </span>
      </div>

      {run.stale && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-warn-bg px-7 py-2 text-xs text-text-primary">
          <Icon.AlertTriangle size={14} className="text-warn" />
          <span className="font-semibold">{t("page.stale")}</span>
          <span className="mono text-text-secondary">{t("page.staleLink", { sha: run.head_sha.slice(0, 7) })}</span>
        </div>
      )}

      {run.columns.length === 0 ? (
        <EmptyState icon="Cpu" title={t("page.noAgentRuns")} />
      ) : (
        view === "tabs" && agent ? (
          <TabsView
            columns={run.columns}
            selected={agent}
            prId={run.pr_id}
            repoFullName={repoFullName}
            headSha={run.head_sha}
            expandedFindingId={expandedFindingId}
            onSelect={(id) => {
              setExpandedFindingId(null);
              setParams({ [PARAM_AGENT]: id });
            }}
            onOpenTrace={openTrace}
          />
        ) : (
          <ColumnsView
            columns={run.columns}
            ranAt={run.ran_at}
            now={now}
            cancelling={cancel.isPending}
            onOpenTrace={openTrace}
            onCancel={(id) => cancel.mutate([id])}
          />
        )
      )}

      <DisagreementsBlock
        columns={run.columns}
        conflicts={run.conflicts}
        repoId={repoId}
        prNumber={prNumber}
        onOpenTake={(runId, findingId) => {
          setExpandedFindingId(findingId);
          setParams({ [PARAM_VIEW]: "tabs", [PARAM_AGENT]: runId });
        }}
      />

      {traceColumn && (
        <RunTraceDrawer
          key={traceColumn.run_id}
          runId={traceColumn.run_id}
          agentName={traceColumn.agent_name}
          prNumber={prNumber}
          findings={traceColumn.findings}
          running={traceColumn.status === "running"}
          onClose={() => setParams({ [PARAM_TRACE]: null })}
        />
      )}
    </AppShell>
  );
}
