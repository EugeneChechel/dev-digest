/* /ci-runs — CI Runs (M6-export-to-ci): stored runs show at once; opening the page and Refresh
   pull finished runs from GitHub, repos that fail are listed above the table. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useCiRefresh, useCiRuns } from "@/lib/hooks/ci";

export function CiRunsView() {
  const t = useTranslations("ci");
  const router = useRouter();
  const runs = useCiRuns();
  const refresh = useCiRefresh();
  const crumb = [{ label: t("page.crumb") }];
  const shell = (body: React.ReactNode) => <AppShell crumb={crumb}>{body}</AppShell>;

  if (runs.isError && !runs.data) {
    return shell(<ErrorState title={t("runs.loadError")} onRetry={() => void runs.refetch()} />);
  }
  if (runs.isLoading || !runs.data) {
    return shell(
      <div className="flex flex-col gap-3 p-6" role="status" aria-busy="true" aria-label={t("runs.refreshing")}>
        <Skeleton height={28} width={240} />
        <Skeleton height={64} />
      </div>,
    );
  }

  const errors = refresh.data?.errors ?? [];
  const refreshing = refresh.isFetching;
  return shell(
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold text-text-primary">{t("runs.title")}</h1>
          <p className="m-0 text-sm text-text-secondary">{t("runs.subtitle")}</p>
        </div>
        <Button
          kind="secondary"
          size="sm"
          icon="RefreshCw"
          loading={refreshing}
          disabled={refreshing}
          onClick={() => void refresh.refetch()}
        >
          {refreshing ? t("runs.refreshing") : t("runs.refresh")}
        </Button>
      </header>
      {(errors.length > 0 || refresh.isError) && (
        <div role="alert" className="rounded-lg border border-border bg-warn-bg p-3 text-sm text-text-primary">
          <div className="font-medium">{t(refresh.isError ? "runs.refreshFailed" : "runs.refreshErrorsTitle")}</div>
          <ul className="m-0 mt-1 list-disc pl-5">
            {refresh.isError && <li className="whitespace-pre-wrap break-words">{refresh.error.message}</li>}
            {errors.map((e) => (
              <li key={e.repo} className="whitespace-pre-wrap break-words">
                <span className="font-mono">{e.repo}</span>: {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {runs.data.length === 0 ? (
        <EmptyState
          icon="Workflow"
          title={t("runs.emptyTitle")}
          body={t("runs.emptyBody")}
          cta={t("runs.emptyCta")}
          onCta={() => router.push("/agents")}
        />
      ) : (
        <CiRunsTable runs={runs.data} />
      )}
    </div>,
  );
}
