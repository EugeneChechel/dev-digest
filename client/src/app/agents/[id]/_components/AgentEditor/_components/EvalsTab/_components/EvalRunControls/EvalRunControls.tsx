/* EvalRunControls — Run all evals button, hint, progress of the active run and run errors
   (SPEC-22 AC-23…AC-29). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, ProgressBar } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { modelCallsLowerBound, runPercent } from "../../helpers";

interface Props {
  agentVersion: number;
  datasetVersion: number;
  caseCount: number;
  /** Run being polled (queued or running), if any. */
  active: EvalRunSummary | null;
  /** Latest run that ended with `failed`, shown until a new run starts. */
  failed: EvalRunSummary | null;
  starting: boolean;
  startError: unknown;
  onRun: () => void;
}

export function EvalRunControls({ agentVersion, datasetVersion, caseCount, active, failed, starting, startError, onRun }: Props) {
  const t = useTranslations("eval");
  const busy = starting || !!active;
  const apiError = startError instanceof ApiError ? startError : null;
  const provider = (apiError?.details as { provider?: string } | undefined)?.provider ?? t("common.unknown");

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          kind="primary"
          icon="Play"
          loading={busy}
          disabled={busy || caseCount === 0}
          aria-label={t("evalsTab.run.buttonAria")}
          onClick={onRun}
        >
          {starting ? t("evalsTab.run.starting") : t("evalsTab.run.button", { count: caseCount })}
        </Button>
        <span className="text-xs text-text-secondary">
          {t("evalsTab.run.hint", {
            agentVersion,
            datasetVersion,
            count: caseCount,
            calls: modelCallsLowerBound(caseCount),
          })}
        </span>
      </div>
      {active && (
        <div role="status" aria-live="polite" className="flex max-w-md flex-col gap-1">
          <span className="text-xs text-text-secondary">
            {active.status === "queued"
              ? t("evalsTab.run.queued")
              : t("evalsTab.run.progress", { finished: active.cases_finished, total: active.case_count })}
          </span>
          <ProgressBar value={runPercent(active.cases_finished, active.case_count)} />
        </div>
      )}
      {!active && failed && (
        <p role="alert" className="m-0 text-sm text-crit">
          {failed.error ? t("evalsTab.run.failed", { error: failed.error }) : t("evalsTab.run.failedNoText")}
        </p>
      )}
      {apiError?.code === "no_api_key" ? (
        <p role="alert" className="m-0 flex flex-wrap items-center gap-2 text-sm text-crit">
          <span>{t("evalsTab.run.noApiKey", { provider })}</span>
          <Link href="/settings/api-keys" className="text-accent-text underline">
            {t("evalsTab.run.noApiKeyLink")}
          </Link>
        </p>
      ) : (
        startError != null && (
          <p role="alert" className="m-0 text-sm text-crit">
            {apiError?.message || t("evalsTab.run.startFailed")}
          </p>
        )
      )}
    </section>
  );
}
