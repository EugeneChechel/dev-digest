/* /repos/:repoId/tour — Onboarding Tour (M5). Stored tour + background generation
   (polling lives in the hook), stale/failed banners, one recovery action, Copy as Markdown. */
"use client";

import React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { OnboardingGeneration, OnboardingResponse } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { ApiError } from "@/lib/api";
import { formatUsd } from "@/lib/format";
import { useSettings } from "@/lib/hooks/core";
import { useGenerateOnboarding, useOnboardingTour } from "@/lib/hooks/onboarding";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { useActiveRepo } from "@/lib/repo-context";
import { API_KEYS_HREF, SECTION_IDS } from "./constants";
import {
  firstRecoveryAction,
  indexWarning,
  onboardingModelLabel,
  onboardingProviderLabel,
  orderedReasons,
  sha7,
  tourToMarkdown,
} from "./helpers";
import { ArchitectureCard } from "./_components/ArchitectureCard";
import { CopyButton } from "./_components/CopyButton";
import { CriticalPathsCard } from "./_components/CriticalPathsCard";
import { FirstTasksCard } from "./_components/FirstTasksCard";
import { OnThisPage } from "./_components/OnThisPage";
import { ReadingPathCard } from "./_components/ReadingPathCard";
import { RunStepsCard } from "./_components/RunStepsCard";
import { TourSection } from "./_components/TourSection";
import { TourStatus } from "./_components/TourStatus";

const BANNER = "flex flex-wrap items-center gap-3 rounded-lg border border-border bg-bg-surface px-4 py-3 text-sm";

export function OnboardingTourView({ repoId }: { repoId: string }) {
  const t = useTranslations("onboarding");
  const format = useFormatter();
  const { repos, reposLoaded } = useActiveRepo();
  const pickRepo = !repoId || repoId === "_";

  const tourQuery = useOnboardingTour(repoId, { enabled: !pickRepo });
  const generate = useGenerateOnboarding(repoId);
  const settings = useSettings();
  const data = tourQuery.data;
  const isEmpty = !!data && !data.tour && data.generation.state === "idle";
  const intel = useRepoIntelStatus(isEmpty ? repoId : null);
  const resync = useResyncRepoIntel(repoId);

  const repo = reposLoaded ? (repos.find((r) => r.id === repoId) ?? null) : null;
  const fullName = repo?.full_name ?? null;
  const generating = data?.generation.state === "generating" || generate.isPending;
  // Banner for a failed generation names the CURRENT onboarding provider (default when settings fail).
  const currentProvider = onboardingProviderLabel(settings.data);
  const provider = data?.tour?.metadata.provider ?? currentProvider;

  const crumb = [{ label: t("breadcrumb") }];
  const shell = (body: React.ReactNode) => <AppShell crumb={crumb}>{body}</AppShell>;

  if (pickRepo) {
    return shell(<EmptyState icon="GitBranch" title={t("pickRepo.title")} body={t("pickRepo.body")} />);
  }
  if (tourQuery.isError) {
    if (tourQuery.error instanceof ApiError && tourQuery.error.status === 404) {
      return shell(
        <EmptyState
          icon="GitBranch"
          title={t("notFound.title")}
          body={
            <>
              {t("notFound.body")}{" "}
              <Link href="/" className="text-accent-text hover:underline">
                {t("notFound.cta")}
              </Link>
            </>
          }
        />,
      );
    }
    return shell(
      <ErrorState
        title={t("loadError.title")}
        body={t("loadError.body")}
        onRetry={() => void tourQuery.refetch()}
      />,
    );
  }
  if (tourQuery.isLoading || !data) {
    return shell(
      <div className="flex flex-col gap-4 p-6" aria-busy="true">
        {SECTION_IDS.map((id) => (
          <Skeleton key={id} height={96} />
        ))}
      </div>,
    );
  }

  const start = () => generate.mutate();
  const doResync = () => resync.mutate();
  const reasonTexts = (generation: OnboardingGeneration) =>
    orderedReasons(generation.reasons).map((r) => (
      <li key={r}>{t(`reason.${r}`, { provider: currentProvider, indexed: 0, total: 0 })}</li>
    ));

  const generatingBanner = generating && (
    <div role="status" className={BANNER}>
      {t("generating")}
    </div>
  );
  const failedBanner = data.generation.state === "failed" && (
    <div role="alert" className={`${BANNER} border-crit`}>
      <div className="flex flex-1 flex-col gap-1">
        <strong className="text-text-primary">{t("failed.title")}</strong>
        <ul className="m-0 list-none p-0 text-text-secondary">{reasonTexts(data.generation)}</ul>
      </div>
      <Button kind="secondary" size="sm" disabled={generating} onClick={start}>
        {t("actions.retry")}
      </Button>
    </div>
  );
  const resyncNote = resync.isSuccess && (
    <span role="status" className="text-sm text-text-secondary">
      {t("actions.resyncStarted")}
    </span>
  );

  // ---- No tour yet ----
  if (!data.tour) {
    const warning = intel.isSuccess || intel.isError ? indexWarning(intel.data) : { kind: "none" as const };
    return shell(
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <h1 className="m-0 text-xl font-semibold text-text-primary">{t("title")}</h1>
        {failedBanner}
        {generatingBanner}
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-bg-surface p-6">
          <div className="text-base font-semibold text-text-primary">{t("empty.title")}</div>
          <p className="m-0 text-sm text-text-secondary">{t("empty.body")}</p>
          {!settings.isLoading && (
            <p className="m-0 text-sm text-text-muted">
              {t("empty.oneCall", { model: onboardingModelLabel(settings.data) })}
            </p>
          )}
          {warning.kind === "warn" && (
            <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-warn">
              <span>
                {warning.status === "missing"
                  ? t("empty.indexMissing")
                  : t("empty.indexWarning", { status: warning.status })}
              </span>
              <Button kind="secondary" size="sm" loading={resync.isPending} onClick={doResync}>
                {t("actions.resync")}
              </Button>
              {resyncNote}
            </div>
          )}
          {warning.kind === "unsupportedLanguage" && (
            <p role="status" className="m-0 text-sm text-warn">
              {t("empty.unsupportedLanguage")}
            </p>
          )}
          <Button kind="primary" disabled={generating} loading={generate.isPending} onClick={start}>
            {t("empty.cta")}
          </Button>
          {generate.isError && (
            <p role="alert" className="m-0 text-sm text-crit">
              {t("failed.title")}
            </p>
          )}
        </div>
      </div>,
    );
  }

  // ---- Stored tour ----
  const tour = data.tour;
  const m = tour.metadata;
  const recovery = m.status === "full" ? null : firstRecoveryAction(m.reasons);
  const markdown = repo ? tourToMarkdown(tour, repo.full_name, (k, v) => t(k as never, v as never)) : "";
  const costPart = m.llm_calls === 1 ? (m.cost_usd == null ? t("header.costUnknown") : formatUsd(m.cost_usd)) : null;
  const callsText = t("header.modelCalls", { count: m.llm_calls });
  const callsLine = m.llm_calls === 1 ? [callsText, costPart, m.model].join(" · ") : callsText;

  return shell(
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="m-0 text-xl font-semibold text-text-primary">
            {t("header.title", { repo: fullName ?? "" }).trim()}
          </h1>
          <div className="flex items-center gap-2">
            <CopyButton text={markdown} label={t("actions.copyMarkdown")} disabled={!repo} />
            <Button
              kind="secondary"
              size="sm"
              icon="RefreshCw"
              aria-label={t("actions.regenerateLabel")}
              disabled={generating}
              onClick={start}
            >
              {t("actions.regenerate")}
            </Button>
          </div>
        </div>
        <p className="m-0 text-sm text-text-secondary">
          {t("header.meta", {
            relative: format.relativeTime(new Date(m.generated_at)),
            indexed: format.number(m.files_indexed),
            total: format.number(m.files_total),
            sha: sha7(m.indexed_sha),
          })}
        </p>
        <p className="m-0 text-sm text-text-secondary">{callsLine}</p>
        {m.truncated && <p className="m-0 text-sm text-text-secondary">{t("header.truncated")}</p>}
        <TourStatus
          status={m.status}
          reasons={m.reasons}
          provider={provider}
          indexed={m.files_indexed}
          total={m.files_total}
        >
          {recovery === "resync" && (
            <Button kind="secondary" size="sm" loading={resync.isPending} onClick={doResync}>
              {t("actions.resync")}
            </Button>
          )}
          {recovery === "addKey" && (
            <Link href={API_KEYS_HREF} className="text-sm text-accent-text hover:underline">
              {t("actions.addKey")}
            </Link>
          )}
          {recovery === "retry" && (
            <Button kind="secondary" size="sm" disabled={generating} onClick={start}>
              {t("actions.retry")}
            </Button>
          )}
          {resyncNote}
        </TourStatus>
      </header>

      {generatingBanner}
      {failedBanner}
      {data.stale && <StaleBanner data={data} generating={generating} onRegenerate={start} />}

      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <aside className="hidden lg:block">
          <OnThisPage />
        </aside>
        <div className="flex min-w-0 flex-col gap-4">
          <TourSection id="architecture" title={t("sections.architecture")}>
            <ArchitectureCard architecture={tour.architecture_overview} />
          </TourSection>
          <TourSection id="critical" title={t("sections.critical")}>
            <CriticalPathsCard items={tour.critical_paths} fullName={fullName} sha={m.indexed_sha} />
          </TourSection>
          <TourSection id="run" title={t("sections.run")}>
            <RunStepsCard steps={tour.how_to_run} />
          </TourSection>
          <TourSection id="reading" title={t("sections.reading")}>
            <ReadingPathCard
              items={tour.guided_reading}
              fullName={fullName}
              sha={m.indexed_sha}
              rankSignal={m.rank_signal}
            />
          </TourSection>
          <TourSection id="tasks" title={t("sections.tasks")}>
            <FirstTasksCard tasks={tour.first_tasks} status={m.status} />
          </TourSection>
        </div>
      </div>
    </div>,
  );
}

function StaleBanner({
  data,
  generating,
  onRegenerate,
}: {
  data: OnboardingResponse;
  generating: boolean;
  onRegenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  const text = data.stale_reasons.includes("index_moved")
    ? t("stale.indexMoved", { sha: sha7(data.index_sha ?? "") })
    : t("stale.generatorChanged");
  return (
    <div role="status" className={`${BANNER} border-warn`}>
      <span className="flex-1 text-text-primary">{text}</span>
      <Button kind="secondary" size="sm" disabled={generating} onClick={onRegenerate}>
        {t("actions.regenerate")}
      </Button>
    </div>
  );
}
