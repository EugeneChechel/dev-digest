/* EvalTrendChart — recall, precision and citation (grounding) pass rate per finished run, oldest
   first. The tooltip shows model, prompt (agent) version, eval set version, cost and cases (trials).
   Points on different eval sets are not directly comparable: a warning names the versions and a
   dashed line marks each change of set. */
"use client";

import React from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatRate } from "@/lib/eval";
import { trendDatasetVersions, trendPoints, type TrendPoint } from "../../helpers";

const SERIES = [
  { key: "recall", color: "var(--accent)" },
  { key: "precision", color: "var(--ok)" },
  { key: "citation", color: "var(--warn)" },
] as const;

export function EvalTrendChart({ runs }: { runs: EvalRunSummary[] }) {
  const t = useTranslations("eval");
  const points = React.useMemo(() => trendPoints(runs), [runs]);
  const versions = trendDatasetVersions(points);

  return (
    <section aria-labelledby="eval-trend-title" className="flex flex-col gap-2">
      <h2 id="eval-trend-title" className="m-0 text-sm font-semibold text-text-primary">
        {t("evalsTab.trend.title")}
      </h2>
      {points.length < 2 ? (
        <p className="m-0 text-sm text-text-secondary">{t("evalsTab.trend.notEnough")}</p>
      ) : (
        <>
          {versions.length > 1 && (
            <div role="status" className="rounded-md border border-warn bg-warn-bg px-3 py-2 text-sm text-warn">
              {t("evalsTab.trend.mixedSets", { versions: versions.map((v) => `d${v}`).join(", ") })}
            </div>
          )}
          <div
            className="h-56 w-full rounded-lg border border-border bg-bg-surface p-2"
            role="img"
            aria-label={t("evalsTab.trend.aria", { count: points.length })}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 12, right: 16, bottom: 4, left: -8 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="n"
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickFormatter={(n: number) => `#${n}`}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 1]}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                {points
                  .filter((p) => p.datasetChanged)
                  .map((p) => (
                    <ReferenceLine
                      key={p.id}
                      x={p.n}
                      stroke="var(--warn)"
                      strokeDasharray="4 4"
                      label={{ value: `d${p.dataset_version}`, fill: "var(--warn)", fontSize: 10, position: "top" }}
                    />
                  ))}
                <Tooltip content={<TrendTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: 12 }}
                  formatter={(key: string) => t(`evalsTab.trend.series.${key}` as never)}
                />
                {SERIES.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: TrendPoint }[] }) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const locale = useLocale();
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  const na = t("common.na");
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary shadow">
      <strong>
        #{p.n} · {format.dateTime(new Date(p.created_at), { dateStyle: "medium", timeStyle: "short" })}
      </strong>
      <span className="font-mono">
        {p.provider}/{p.model}
      </span>
      <span>{t("evalsTab.trend.tooltip.versions", { prompt: p.agent_version, dataset: p.dataset_version })}</span>
      <span>
        {t("evalsTab.trend.tooltip.metrics", {
          recall: formatRate(p.recall, na, locale),
          precision: formatRate(p.precision, na, locale),
          citation: formatRate(p.citation, na, locale),
        })}
      </span>
      <span>{t("evalsTab.trend.tooltip.trials", { passed: p.cases_passed, total: p.case_count })}</span>
      <span>
        {t("evalsTab.trend.tooltip.cost", {
          cost: p.cost_usd == null ? na : format.number(p.cost_usd, { style: "currency", currency: "USD", maximumFractionDigits: 4 }),
        })}
      </span>
      {p.datasetChanged && <span className="text-warn">{t("evalsTab.trend.tooltip.setChanged")}</span>}
    </div>
  );
}
