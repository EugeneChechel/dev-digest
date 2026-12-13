/* EvalMetricCards — recall, precision, citation accuracy and cases passed of the latest finished
   run, each with a signed delta against the run before it (SPEC-22 AC-18, AC-19, AC-46, AC-47). */
"use client";

import React from "react";
import { useLocale, useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { DELTA_ARROW, deltaDirection, formatRate, signedDelta, type DeltaKind } from "@/lib/eval";
import type { MetricDeltas } from "../../helpers";

interface Props {
  latest: EvalRunSummary | null;
  deltas: MetricDeltas | null;
}

export function EvalMetricCards({ latest, deltas }: Props) {
  const t = useTranslations("eval");
  const locale = useLocale();
  const na = t("common.na");

  if (!latest) {
    return (
      <p className="m-0 rounded-lg border border-border bg-bg-surface px-4 py-3 text-sm text-text-secondary">
        {t("evalsTab.metrics.noRuns")}
      </p>
    );
  }

  const cards: { key: string; label: string; value: string; delta: number | null | undefined; kind: DeltaKind }[] = [
    { key: "recall", label: t("evalsTab.metrics.recall"), value: formatRate(latest.recall, na, locale), delta: deltas?.recall, kind: "rate" },
    { key: "precision", label: t("evalsTab.metrics.precision"), value: formatRate(latest.precision, na, locale), delta: deltas?.precision, kind: "rate" },
    {
      key: "citation",
      label: t("evalsTab.metrics.citationAccuracy"),
      value: formatRate(latest.citation_pass_rate, na, locale),
      delta: deltas?.citation_pass_rate,
      kind: "rate",
    },
    {
      key: "passed",
      label: t("evalsTab.metrics.casesPassed"),
      value: t("common.passedOf", { passed: latest.cases_passed, total: latest.case_count }),
      delta: deltas?.cases_passed,
      kind: "count",
    },
  ];

  return (
    <section aria-label={t("evalsTab.metrics.vsPrevious")} className="flex flex-col gap-2">
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
        {cards.map((c) => {
          const direction = deltaDirection(c.delta);
          const text = signedDelta(c.delta, c.kind, locale);
          return (
            <li key={c.key} className="flex flex-col gap-1 rounded-lg border border-border bg-bg-surface px-4 py-3">
              <span className="text-xs text-text-secondary">{c.label}</span>
              <span className="text-xl font-semibold text-text-primary">{c.value}</span>
              <span className="text-xs text-text-muted">
                {text && direction ? `${DELTA_ARROW[direction]} ${text}`.trim() : t("evalsTab.metrics.noDelta")}
              </span>
            </li>
          );
        })}
      </ul>
      <span className="text-xs text-text-secondary">
        {t("evalsTab.metrics.invalidCitations", { count: latest.invalid_citations })}
      </span>
    </section>
  );
}
