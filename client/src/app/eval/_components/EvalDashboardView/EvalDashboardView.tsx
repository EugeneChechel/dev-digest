/* /eval — Eval Dashboard (SPEC-22 AC-40…AC-47): the latest eval run of every agent, a Stale
   badge when config or eval set changed, and the recent runs of all agents. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { EvalDashboardRow, EvalRunSummary } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { evalsTabHref, formatRate } from "@/lib/eval";
import { useEvalDashboard, useStartAllEvalRuns } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { isActivationKey, isDashboardEmpty, metricsRun, runInProgress, runnableAgentIds } from "./helpers";

const TH = "px-3 py-2 text-left text-xs font-medium text-text-secondary";
const TD = "px-3 py-2 text-sm text-text-primary";

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const query = useEvalDashboard();
  const crumb = [{ label: t("dashboard.breadcrumb") }, { label: t("dashboard.title") }];
  const shell = (body: React.ReactNode) => <AppShell crumb={crumb}>{body}</AppShell>;

  if (query.isError && !query.data) {
    return shell(<ErrorState title={t("dashboard.loadError")} onRetry={() => void query.refetch()} />);
  }
  if (query.isLoading || !query.data) {
    return shell(
      <div className="flex flex-col gap-3 p-6" role="status" aria-busy="true" aria-label={t("common.loading")}>
        <Skeleton height={28} width={240} />
        <Skeleton height={64} />
        <Skeleton height={64} />
      </div>,
    );
  }

  const data = query.data;
  return shell(
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold text-text-primary">{t("dashboard.title")}</h1>
          <p className="m-0 text-sm text-text-secondary">{t("dashboard.subtitle")}</p>
        </div>
        <RunAllButton agentIds={runnableAgentIds(data.agents)} />
      </header>
      {isDashboardEmpty(data) ? (
        <EmptyState icon="FlaskConical" title={t("dashboard.empty.title")} body={t("dashboard.empty.body")} />
      ) : (
        <>
          <AgentsTable rows={data.agents} />
          <RecentRuns runs={data.recent_runs} />
        </>
      )}
    </div>,
  );
}

function RunAllButton({ agentIds }: { agentIds: string[] }) {
  const t = useTranslations("eval");
  const start = useStartAllEvalRuns();
  const run = () =>
    start.mutate(agentIds, {
      onSuccess: (res) => {
        if (res.failed.length > 0) {
          notify.error(t("dashboard.runAll.partial", { started: res.started, failed: res.failed.length, error: res.failed[0]!.message }));
        } else {
          notify.success(t("dashboard.runAll.started", { started: res.started, active: res.active }));
        }
      },
      onError: () => notify.error(t("dashboard.runAll.failed")),
    });
  return (
    <span title={agentIds.length === 0 ? t("dashboard.runAll.noneHint") : undefined}>
      <Button kind="primary" icon="Play" loading={start.isPending} disabled={start.isPending || agentIds.length === 0} onClick={run}>
        {t("dashboard.runAll.button", { count: agentIds.length })}
      </Button>
    </span>
  );
}

function AgentsTable({ rows }: { rows: EvalDashboardRow[] }) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const na = t("common.na");

  return (
    <section aria-labelledby="eval-dash-agents" className="flex flex-col gap-2">
      <h2 id="eval-dash-agents" className="m-0 text-sm font-semibold text-text-primary">
        {t("dashboard.agents.title")}
      </h2>
      <div className="overflow-x-auto rounded-lg border border-border bg-bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={TH}>{t("dashboard.columns.agent")}</th>
              <th scope="col" className={TH}>{t("dashboard.columns.model")}</th>
              <th scope="col" className={TH}>{t("dashboard.columns.lastRun")}</th>
              <th scope="col" className={TH}>{t("dashboard.columns.recall")}</th>
              <th scope="col" className={TH}>{t("dashboard.columns.precision")}</th>
              <th scope="col" className={TH}>{t("dashboard.columns.citation")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const last = row.latest_run;
              const metrics = metricsRun(row);
              const href = evalsTabHref(row.agent_id);
              return (
                <tr
                  key={row.agent_id}
                  tabIndex={0}
                  aria-label={t("dashboard.agents.open", { name: row.name })}
                  className="cursor-pointer border-b border-border last:border-b-0 hover:bg-bg-hover"
                  onClick={() => router.push(href)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && isActivationKey(e.key)) {
                      e.preventDefault();
                      router.push(href);
                    }
                  }}
                >
                  <td className={TD}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={href} className="font-medium text-text-primary underline-offset-2 hover:underline" onClick={(e) => e.stopPropagation()}>
                        {row.name}
                      </Link>
                      {row.stale && (
                        <span title={t("dashboard.agents.staleHint")}>
                          <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
                            {t("dashboard.agents.stale")}
                          </Badge>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-text-secondary">
                      {t("dashboard.agents.cases", { count: row.case_count, version: row.dataset_version })}
                    </div>
                  </td>
                  <td className={`${TD} font-mono`}>{row.provider}/{row.model}</td>
                  <td className={TD}>
                    {last ? (
                      runInProgress(row) ? (
                        t("dashboard.agents.running")
                      ) : (
                        <>
                          {t("dashboard.agents.lastRun", {
                            version: last.agent_version,
                            date: format.dateTime(new Date(last.created_at), { dateStyle: "medium", timeStyle: "short" }),
                            passed: last.cases_passed,
                            total: last.case_count,
                          })}
                          {last.status === "failed" && (
                            <span className="ml-2 text-xs text-crit">{t("common.runStatus.failed")}</span>
                          )}
                        </>
                      )
                    ) : (
                      t("dashboard.agents.neverRun")
                    )}
                  </td>
                  <td className={TD}>{formatRate(metrics?.recall, na, locale)}</td>
                  <td className={TD}>{formatRate(metrics?.precision, na, locale)}</td>
                  <td className={TD}>{formatRate(metrics?.citation_pass_rate, na, locale)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RecentRuns({ runs }: { runs: EvalRunSummary[] }) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const locale = useLocale();
  const na = t("common.na");

  return (
    <section aria-labelledby="eval-dash-recent" className="flex flex-col gap-2">
      <h2 id="eval-dash-recent" className="m-0 text-sm font-semibold text-text-primary">
        {t("dashboard.recent.title")}
      </h2>
      {runs.length === 0 ? (
        <p className="m-0 text-sm text-text-secondary">{t("dashboard.recent.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-bg-surface">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={TH}>{t("dashboard.recent.columns.agent")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.date")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.agentVersion")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.recall")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.precision")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.citation")}</th>
                <th scope="col" className={TH}>{t("dashboard.recent.columns.passed")}</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-b-0">
                  <td className={TD}>
                    <Link href={evalsTabHref(r.agent_id)} className="underline-offset-2 hover:underline">
                      {r.agent_name}
                    </Link>
                  </td>
                  <td className={TD}>{format.dateTime(new Date(r.created_at), { dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className={TD}>{t("common.version", { version: r.agent_version })}</td>
                  <td className={TD}>{formatRate(r.recall, na, locale)}</td>
                  <td className={TD}>{formatRate(r.precision, na, locale)}</td>
                  <td className={TD}>{formatRate(r.citation_pass_rate, na, locale)}</td>
                  <td className={TD}>{t("common.passedOf", { passed: r.cases_passed, total: r.case_count })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
