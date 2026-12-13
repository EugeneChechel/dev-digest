/* EvalRunHistory — runs of the agent with metrics and a two-run selection that opens Compare
   (SPEC-22 AC-31…AC-33). */
"use client";

import React from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatUsd } from "@/lib/format";
import { formatRate } from "@/lib/eval";
import { comparePair, pruneSelection, toggleId } from "../../helpers";
import { CompareModal } from "../CompareModal";

const TH = "px-3 py-2 text-left text-xs font-medium text-text-secondary";
const TD = "px-3 py-2 text-sm text-text-primary";

export function EvalRunHistory({ runs }: { runs: EvalRunSummary[] }) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const locale = useLocale();
  const na = t("common.na");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [open, setOpen] = React.useState(false);
  // The vendored Button is not ref-forwarding: wrap it to put focus back after the modal closes.
  const compareWrap = React.useRef<HTMLSpanElement>(null);

  const ids = pruneSelection(selected, runs);
  const pair = comparePair(ids, runs);

  if (runs.length === 0) {
    return <p className="m-0 text-sm text-text-secondary">{t("history.empty")}</p>;
  }

  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <section aria-labelledby="eval-history-title" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="eval-history-title" className="m-0 text-sm font-semibold text-text-primary">
          {t("history.title")}
        </h2>
        <span className="text-xs text-text-muted">{t("common.runsCount", { count: runs.length })}</span>
        <span ref={compareWrap} className="ml-auto inline-flex items-center gap-2">
          {pair ? (
            <Button kind="secondary" size="sm" icon="Layers" onClick={() => setOpen(true)}>
              {t("history.compare")}
            </Button>
          ) : (
            <span className="text-xs text-text-secondary">{t("history.compareHint")}</span>
          )}
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={TH}>
                <span className="sr-only">{t("history.columns.select")}</span>
              </th>
              <th scope="col" className={TH}>{t("history.columns.ranAt")}</th>
              <th scope="col" className={TH}>{t("history.columns.agentVersion")}</th>
              <th scope="col" className={TH}>{t("history.columns.model")}</th>
              <th scope="col" className={TH}>{t("history.columns.datasetVersion")}</th>
              <th scope="col" className={TH}>{t("history.columns.recall")}</th>
              <th scope="col" className={TH}>{t("history.columns.precision")}</th>
              <th scope="col" className={TH}>{t("history.columns.citation")}</th>
              <th scope="col" className={TH}>{t("history.columns.invalidCitations")}</th>
              <th scope="col" className={TH}>{t("history.columns.passed")}</th>
              <th scope="col" className={TH}>{t("history.columns.cost")}</th>
              <th scope="col" className={TH}>{t("history.columns.status")}</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-b-0">
                <td className={TD}>
                  <input
                    type="checkbox"
                    checked={ids.includes(r.id)}
                    disabled={r.status !== "done"}
                    aria-label={t("history.select", { when: when(r.created_at) })}
                    onChange={() => setSelected((cur) => toggleId(pruneSelection(cur, runs), r.id))}
                  />
                </td>
                <td className={TD}>{when(r.created_at)}</td>
                <td className={TD}>{t("common.version", { version: r.agent_version })}</td>
                <td className={`${TD} font-mono`}>{r.model}</td>
                <td className={TD}>{t("common.datasetVersion", { version: r.dataset_version })}</td>
                <td className={TD}>{formatRate(r.recall, na, locale)}</td>
                <td className={TD}>{formatRate(r.precision, na, locale)}</td>
                <td className={TD}>{formatRate(r.citation_pass_rate, na, locale)}</td>
                <td className={TD}>{r.invalid_citations}</td>
                <td className={TD}>
                  {t("common.passedOf", { passed: r.cases_passed, total: r.case_count })}
                  {r.cases_errored > 0 && (
                    <span className="ml-2 text-xs text-warn">{t("history.erroredCount", { count: r.cases_errored })}</span>
                  )}
                </td>
                <td className={TD}>{formatUsd(r.cost_usd)}</td>
                <td className={TD}>
                  <Badge>{t(`common.runStatus.${r.status}`)}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && pair && (
        <CompareModal
          baseId={pair.base.id}
          headId={pair.head.id}
          onClose={() => setOpen(false)}
          onReturnFocus={() => compareWrap.current?.querySelector("button")?.focus()}
        />
      )}
    </section>
  );
}
