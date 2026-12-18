/* CiRunsTable — finished CI runs (M6-export-to-ci). Shared by the CI Runs page and the agent's CI tab.
   Run data and failure reasons come from a CI artifact, so they are rendered as plain text only;
   "View job" is a link only for https://github.com/ URLs. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { CiRun, CiRunStatus } from "@devdigest/shared";
import { isGithubUrl } from "@/lib/github-urls";
import { MAX_ROWS, SHORT_SHA } from "./constants";
import { NO_VALUE, formatUsd } from "@/lib/format";


const STATUS_CLASS: Record<CiRunStatus, string> = {
  succeeded: "bg-ok-bg text-ok",
  no_findings: "bg-bg-hover text-text-secondary",
  failed: "bg-crit-bg text-crit",
};

const TH = "px-3 py-2 text-left text-xs font-medium text-text-secondary";
const TD = "px-3 py-2 align-top text-sm text-text-primary";

export function CiRunsTable({ runs }: { runs: CiRun[] }) {
  const t = useTranslations("ci");
  const format = useFormatter();

  const duration = (ms: number | null) =>
    ms == null ? NO_VALUE : t("runs.durationSeconds", { seconds: format.number(ms / 1000, { maximumFractionDigits: 1 }) });

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-bg-elevated">
      <table className="w-full border-collapse">
        <thead className="border-b border-border bg-bg-surface">
          <tr>
            <th className={TH}>{t("runs.table.timestamp")}</th>
            <th className={TH}>{t("runs.table.pullRequest")}</th>
            <th className={TH}>{t("runs.table.repo")}</th>
            <th className={TH}>{t("runs.table.commit")}</th>
            <th className={TH}>{t("runs.table.agent")}</th>
            <th className={TH}>{t("runs.table.status")}</th>
            <th className={TH}>{t("runs.table.verdict")}</th>
            <th className={TH}>{t("runs.table.findings")}</th>
            <th className={TH}>{t("runs.table.cost")}</th>
            <th className={TH}>{t("runs.table.duration")}</th>
            <th className={TH}>{t("runs.table.job")}</th>
          </tr>
        </thead>
        <tbody>
          {runs.slice(0, MAX_ROWS).map((run) => {
            const pr = run.pr_number == null ? NO_VALUE : `#${run.pr_number}`;
            return (
              <tr key={run.id} className="border-b border-border last:border-b-0">
                <td className={`${TD} whitespace-nowrap text-text-secondary`}>
                  {format.dateTime(new Date(run.ran_at), { dateStyle: "medium", timeStyle: "short" })}
                </td>
                <td className={`${TD} font-mono`}>{pr}</td>
                <td className={`${TD} font-mono`}>{run.repo}</td>
                <td className={`${TD} font-mono`} title={run.head_sha ?? undefined}>
                  {run.head_sha ? run.head_sha.slice(0, SHORT_SHA) : NO_VALUE}
                </td>
                <td className={TD}>{run.agent ?? NO_VALUE}</td>
                <td className={TD}>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[run.status]}`}>
                    {t(`runs.status.${run.status}`)}
                  </span>
                  {run.status === "failed" && run.error && (
                    <div className="mt-1 max-w-xs whitespace-pre-wrap break-words text-xs text-text-secondary">
                      {t("runs.failureReason", { error: run.error })}
                    </div>
                  )}
                </td>
                <td className={TD}>{run.verdict ? t(`runs.verdict.${run.verdict}`) : NO_VALUE}</td>
                <td className={`${TD} tabular-nums`}>{run.findings_count ?? NO_VALUE}</td>
                <td className={`${TD} font-mono tabular-nums`}>{formatUsd(run.cost_usd)}</td>
                <td className={`${TD} tabular-nums`}>{duration(run.duration_ms)}</td>
                <td className={TD}>
                  {isGithubUrl(run.github_url) ? (
                    <a
                      href={run.github_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("runs.viewJobLabel", { repo: run.repo, pr })}
                      className="text-accent-text hover:underline"
                    >
                      {t("runs.viewJob")}
                    </a>
                  ) : (
                    NO_VALUE
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
