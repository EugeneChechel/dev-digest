/* CompareModal — two finished runs side by side: metric deltas, fixed / regressed cases, config
   differences and a line diff of the system prompt (SPEC-22 AC-33…AC-39). Old run on the left. */
"use client";

import React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button, ErrorState, Modal, Skeleton } from "@devdigest/ui";
import type { EvalCompare } from "@devdigest/shared";
import { DELTA_ARROW, deltaDirection, formatRate, signedDelta, type DeltaKind } from "@/lib/eval";
import { formatUsd } from "@/lib/format";
import { useEvalCompare } from "@/lib/hooks/eval";
import { useFocusTrap } from "@/lib/use-focus-trap";
import {
  casesWithLabel,
  countLabel,
  hasPromptChange,
  promptLineDiff,
  skillList,
  skillsDiffer,
} from "./helpers";

interface Props {
  baseId: string;
  headId: string;
  onClose: () => void;
  onReturnFocus?: () => void;
}

const LINE_CLASS = {
  same: "text-text-secondary",
  added: "bg-ok-bg text-ok",
  removed: "bg-crit-bg text-crit",
} as const;
const LINE_PREFIX = { same: " ", added: "+", removed: "-" } as const;

export function CompareModal({ baseId, headId, onClose, onReturnFocus }: Props) {
  const t = useTranslations("eval");
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const query = useEvalCompare(baseId, headId);
  useFocusTrap(anchorRef, onReturnFocus, onClose);

  const compare = query.data;
  const title = compare
    ? t("compare.title", { base: compare.base.agent_version, head: compare.head.agent_version })
    : t("compare.loading");

  return (
    <Modal
      width={860}
      title={title}
      subtitle={compare ? t("compare.subtitle", { agent: compare.head.agent_name }) : undefined}
      onClose={onClose}
      footer={
        <div className="flex justify-end">
          <Button kind="secondary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      }
    >
      <div ref={anchorRef} className="flex flex-col gap-5 p-6">
        {query.isError ? (
          <ErrorState title={t("compare.loadError")} onRetry={() => void query.refetch()} />
        ) : !compare ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <Skeleton height={64} />
            <Skeleton height={120} />
          </div>
        ) : (
          <CompareBody compare={compare} />
        )}
      </div>
    </Modal>
  );
}

function CompareBody({ compare }: { compare: EvalCompare }) {
  const t = useTranslations("eval");
  const locale = useLocale();
  const na = t("common.na");
  const { base, head, deltas } = compare;

  const cards: { key: string; label: string; old: string; next: string; delta: number | null; kind: DeltaKind }[] = [
    { key: "recall", label: t("compare.cards.recall"), old: formatRate(base.recall, na, locale), next: formatRate(head.recall, na, locale), delta: deltas.recall, kind: "rate" },
    { key: "precision", label: t("compare.cards.precision"), old: formatRate(base.precision, na, locale), next: formatRate(head.precision, na, locale), delta: deltas.precision, kind: "rate" },
    {
      key: "citation",
      label: t("compare.cards.citationAccuracy"),
      old: formatRate(base.citation_pass_rate, na, locale),
      next: formatRate(head.citation_pass_rate, na, locale),
      delta: deltas.citation_pass_rate,
      kind: "rate",
    },
    { key: "cost", label: t("compare.cards.cost"), old: formatUsd(base.cost_usd), next: formatUsd(head.cost_usd), delta: deltas.cost_usd, kind: "usd" },
  ];

  const fixed = casesWithLabel(compare, "fixed");
  const regressed = casesWithLabel(compare, "regressed");
  const cfgA = compare.base_config;
  const cfgB = compare.head_config;
  const lines = promptLineDiff(cfgA.system_prompt, cfgB.system_prompt);

  const configRows: { key: string; label: string; old: string; next: string; differs: boolean }[] = [
    { key: "model", label: t("compare.config.model"), old: cfgA.model, next: cfgB.model, differs: cfgA.model !== cfgB.model },
    { key: "provider", label: t("compare.config.provider"), old: cfgA.provider, next: cfgB.provider, differs: cfgA.provider !== cfgB.provider },
    {
      key: "dataset",
      label: t("compare.config.dataset"),
      old: t("common.datasetVersion", { version: base.dataset_version }),
      next: t("common.datasetVersion", { version: head.dataset_version }),
      differs: base.dataset_version !== head.dataset_version,
    },
    {
      key: "cost",
      label: t("compare.config.cost"),
      old: formatUsd(base.cost_usd),
      next: formatUsd(head.cost_usd),
      differs: base.cost_usd !== head.cost_usd,
    },
    {
      key: "skills",
      label: t("compare.config.skills"),
      old: skillList(cfgA).join(", ") || t("compare.config.noSkills"),
      next: skillList(cfgB).join(", ") || t("compare.config.noSkills"),
      differs: skillsDiffer(cfgA, cfgB),
    },
  ];

  return (
    <>
      {!compare.same_dataset && (
        <p role="alert" className="m-0 rounded-md border border-border bg-warn-bg px-3 py-2 text-sm text-text-primary">
          {t("compare.differentDatasets", { base: base.dataset_version, head: head.dataset_version })}
        </p>
      )}

      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-4">
        {cards.map((c) => {
          const direction = deltaDirection(c.delta);
          const text = signedDelta(c.delta, c.kind, locale);
          return (
            <li key={c.key} className="flex flex-col gap-1 rounded-lg border border-border bg-bg-surface px-4 py-3">
              <span className="text-xs text-text-secondary">{c.label}</span>
              <span className="text-sm font-semibold text-text-primary">{t("compare.cards.change", { old: c.old, new: c.next })}</span>
              <span className="text-xs text-text-muted">
                {text && direction ? `${DELTA_ARROW[direction]} ${text}`.trim() : na}
              </span>
            </li>
          );
        })}
      </ul>

      <section aria-labelledby="eval-compare-cases" className="flex flex-col gap-2">
        <h3 id="eval-compare-cases" className="m-0 text-sm font-semibold text-text-primary">
          {t("compare.cases.title")}
        </h3>
        <CaseNames label={t("compare.cases.fixed", { count: fixed.length })} names={fixed} none={t("compare.cases.none")} tone="text-ok" />
        <CaseNames label={t("compare.cases.regressed", { count: regressed.length })} names={regressed} none={t("compare.cases.none")} tone="text-crit" />
        <p className="m-0 text-xs text-text-secondary">
          {t("compare.cases.unchanged", { pass: countLabel(compare, "unchanged_pass"), fail: countLabel(compare, "unchanged_fail") })}
          {!compare.same_dataset && (
            <>
              {" · "}
              {t("compare.cases.oneSide", { onlyBase: countLabel(compare, "only_base"), onlyHead: countLabel(compare, "only_head") })}
            </>
          )}
        </p>
      </section>

      <section aria-labelledby="eval-compare-config" className="flex flex-col gap-2">
        <h3 id="eval-compare-config" className="m-0 text-sm font-semibold text-text-primary">
          {t("compare.config.title")}
        </h3>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-text-secondary">
              <th scope="col" className="px-2 py-1 text-left font-medium">
                <span className="sr-only">{t("compare.config.title")}</span>
              </th>
              <th scope="col" className="px-2 py-1 text-left font-medium">{t("compare.config.old")}</th>
              <th scope="col" className="px-2 py-1 text-left font-medium">{t("compare.config.new")}</th>
            </tr>
          </thead>
          <tbody>
            {configRows.map((r) => (
              <tr key={r.key} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-2 py-1 text-left font-medium text-text-secondary">{r.label}</th>
                <td className="px-2 py-1 text-text-primary">{r.old}</td>
                <td className="px-2 py-1 text-text-primary">
                  {r.next}
                  {r.differs && <span className="ml-2 text-xs font-semibold text-warn">{t("compare.config.differs")}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="eval-compare-prompt" className="flex flex-col gap-2">
        <h3 id="eval-compare-prompt" className="m-0 text-sm font-semibold text-text-primary">
          {t("compare.prompt.title")}
        </h3>
        {hasPromptChange(lines) ? (
          <>
            <span className="text-xs text-text-secondary">
              {t("compare.prompt.legend", { base: cfgA.agent_version, head: cfgB.agent_version })}
            </span>
            {/* Prompt text is rendered as plain text, never as HTML or markdown (AC-50). */}
            <pre className="m-0 max-h-72 overflow-auto rounded-md border border-border bg-code-bg p-2 font-mono text-xs">
              {lines.map((l, i) => (
                <div key={i} className={`whitespace-pre-wrap break-words px-1 ${LINE_CLASS[l.kind]}`}>
                  <span aria-hidden="true">{LINE_PREFIX[l.kind]} </span>
                  {l.kind !== "same" && (
                    <span className="sr-only">{l.kind === "added" ? t("compare.prompt.added") : t("compare.prompt.removed")}: </span>
                  )}
                  {l.text}
                </div>
              ))}
            </pre>
          </>
        ) : (
          <p className="m-0 text-sm text-text-secondary">{t("compare.prompt.noChange")}</p>
        )}
      </section>
    </>
  );
}

function CaseNames({ label, names, none, tone }: { label: string; names: string[]; none: string; tone: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={`text-xs font-semibold ${tone}`}>{label}</span>
      {names.length === 0 ? (
        <span className="text-xs text-text-muted">{none}</span>
      ) : (
        <ul className="m-0 list-disc pl-5 text-sm text-text-primary">
          {names.map((n, i) => (
            <li key={`${n}-${i}`}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
