/* /repos/:repoId/multi-agent — Configure run (SPEC-24). Choose a PR (kept in ?pr=), tick agents in
   the shared AgentPicker and start the run; recent multi-agent runs of the PR link to their pages. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, SelectInput, Skeleton } from "@devdigest/ui";
import { AgentPicker } from "@/components/agent-picker";
import { AppShell } from "@/components/app-shell";
import { formatUsd } from "@/lib/format";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/core";
import { usePullMultiAgentRuns, useRepoMultiAgentRuns } from "@/lib/hooks/multi-agent";
import type { MultiAgentRunSummary } from "@devdigest/shared";
import { offeredPulls, parsePrParam } from "./helpers";

export function ConfigureRunView({ repoId, prParam }: { repoId: string; prParam: string | null }) {
  const t = useTranslations("runs");
  const router = useRouter();
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const chosenNumber = parsePrParam(prParam);
  const chosen = pulls.data?.find((p) => p.number === chosenNumber) ?? null;
  const prId = chosen?.id ?? null;
  const recent = usePullMultiAgentRuns(prId);
  // Repo-wide history while no PR is chosen, so past runs stay reachable after navigating back.
  const repoRecent = useRepoMultiAgentRuns(chosen ? null : repoId);
  const crumb = [{ label: t("page.crumb") }];

  if (pulls.isError || agents.isError) {
    const err = pulls.error ?? agents.error;
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          title={t("configure.loadError")}
          body={err instanceof Error ? err.message : undefined}
          onRetry={() => {
            void pulls.refetch();
            void agents.refetch();
          }}
        />
      </AppShell>
    );
  }

  if (pulls.isLoading) {
    return (
      <AppShell crumb={crumb}>
        <div className="flex flex-col gap-4 px-7 py-6" aria-busy="true">
          <Skeleton height={28} width={320} />
          <Skeleton height={160} />
        </div>
      </AppShell>
    );
  }

  const offered = offeredPulls(pulls.data ?? [], chosenNumber);
  if (offered.length === 0) {
    return (
      <AppShell crumb={crumb}>
        <div className="flex flex-col items-center">
          <EmptyState icon="GitPullRequest" title={t("configure.noPulls.title")} body={t("configure.noPulls.body")} />
          <Link href={`/repos/${repoId}/pulls`} className="text-sm font-semibold text-accent-text hover:underline">
            {t("configure.noPulls.cta")}
          </Link>
          {(repoRecent.data ?? []).length > 0 && (
            <div className="mt-6 w-full max-w-3xl px-7">
              <RecentRuns repoId={repoId} title={t("configure.recentRepoRuns")} runs={repoRecent.data ?? []} />
            </div>
          )}
        </div>
      </AppShell>
    );
  }

  const options = [
    { value: "", label: t("page.selectPr") },
    ...offered.map((p) => ({ value: String(p.number), label: t("page.prItem", { number: p.number, title: p.title }) })),
  ];

  return (
    <AppShell crumb={crumb}>
      <div className="flex max-w-3xl flex-col gap-5 px-7 py-6">
        <h1 className="m-0 text-xl font-semibold text-text-primary">{t("page.title")}</h1>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-secondary">
          {t("configure.prLabel")}
          <SelectInput
            mono={false}
            value={chosen ? String(chosen.number) : ""}
            options={options}
            onChange={(v) => router.replace(v ? `/repos/${repoId}/multi-agent?pr=${v}` : `/repos/${repoId}/multi-agent`)}
          />
        </label>

        {!chosen ? (
          <>
            <p className="m-0 text-sm text-text-secondary">{t("configure.pickPrFirst")}</p>
            {repoRecent.isLoading ? (
              <Skeleton height={80} />
            ) : (
              <RecentRuns
                repoId={repoId}
                title={t("configure.recentRepoRuns")}
                empty={t("configure.noRecentRepoRuns")}
                runs={repoRecent.data ?? []}
              />
            )}
          </>
        ) : (
          <>
            <div className="rounded-lg border border-border bg-bg-surface">
              <AgentPicker variant="page" repoId={repoId} prId={prId} prNumber={chosen.number} />
            </div>
            <RecentRuns
              repoId={repoId}
              title={t("configure.recentRuns")}
              empty={t("configure.noRecentRuns")}
              runs={recent.data ?? []}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}

/** Links to past multi-agent runs; rows carry the PR when the list spans the whole repo. */
function RecentRuns({
  repoId,
  title,
  empty,
  runs,
}: {
  repoId: string;
  title: string;
  empty?: string;
  runs: MultiAgentRunSummary[];
}) {
  const t = useTranslations("runs");
  return (
    <section aria-labelledby="recent-runs" className="flex flex-col gap-2">
      <h2 id="recent-runs" className="m-0 text-sm font-semibold text-text-primary">
        {title}
      </h2>
      {runs.length === 0 ? (
        <p className="m-0 text-xs text-text-muted">{empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {runs.map((r) => (
            <li key={r.id}>
              <Link
                href={`/repos/${repoId}/multi-agent/${r.id}`}
                className="flex flex-col gap-0.5 rounded-md border border-border bg-bg-surface px-3 py-2 text-xs text-text-secondary hover:bg-bg-hover"
              >
                {r.pr_number != null && (
                  <span className="truncate font-semibold text-text-primary">
                    {t("configure.prRef", { number: r.pr_number, title: r.pr_title ?? "" })}
                  </span>
                )}
                <span>
                  {t("configure.runRow", {
                    time: new Date(r.ran_at).toLocaleString(),
                    status: t(`page.status.${r.status}`),
                    agents: t("configure.agentsCount", { count: r.agent_names.length }),
                    cost: formatUsd(r.total_cost_usd),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
