/* EvalCaseList — cases of the agent eval set with status, Edit and Delete (SPEC-22 AC-17…AC-22),
   and "New eval case" (Case Editor: a hand-written case from a pasted diff). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Icon } from "@devdigest/ui";
import type { EvalCase } from "@devdigest/shared";
import { EvalCaseModal } from "@/components/eval-case-modal";
import { useDeleteEvalCase } from "@/lib/hooks/eval";
import { CASE_STATUS_VIEW } from "../../constants";
import { expectationCounts } from "../../helpers";

interface Props {
  agentId: string;
  datasetVersion: number;
  cases: EvalCase[];
}

export function EvalCaseList({ agentId, datasetVersion, cases }: Props) {
  const t = useTranslations("eval");
  const del = useDeleteEvalCase(agentId);
  const [editing, setEditing] = React.useState<EvalCase | null>(null);
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  // Focus goes back to the control that opened the modal.
  const trigger = React.useRef<HTMLElement | null>(null);

  const newCase = (
    <>
      <Button
        kind="secondary"
        size="sm"
        icon="Plus"
        aria-label={t("evalsTab.cases.newAria")}
        onClick={(e) => {
          trigger.current = e.currentTarget;
          setWriting(true);
        }}
      >
        {t("evalsTab.cases.new")}
      </Button>
      {writing && (
        <EvalCaseModal
          mode="manual"
          agentId={agentId}
          onClose={() => setWriting(false)}
          onReturnFocus={() => trigger.current?.focus()}
        />
      )}
    </>
  );

  if (cases.length === 0) {
    return (
      <section className="flex flex-col gap-2">
        <div className="flex justify-end">{newCase}</div>
        <EmptyState icon="FlaskConical" title={t("evalsTab.empty.title")} body={t("evalsTab.empty.body")} />
      </section>
    );
  }

  const remove = async (id: string) => {
    setDeleteError(false);
    try {
      await del.mutateAsync(id);
      setConfirmId(null);
    } catch {
      setDeleteError(true);
    }
  };

  return (
    <section aria-labelledby="eval-cases-title" className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <h2 id="eval-cases-title" className="m-0 text-sm font-semibold text-text-primary">
          {t("evalsTab.cases.title")}
        </h2>
        <span className="text-xs text-text-secondary">{t("evalsTab.cases.datasetVersion", { version: datasetVersion })}</span>
        <span className="text-xs text-text-muted">{t("common.casesCount", { count: cases.length })}</span>
        <span className="ml-auto">{newCase}</span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {cases.map((c) => {
          const view = CASE_STATUS_VIEW[c.status];
          const I = Icon[view.icon];
          const { mustFind, mustNot } = expectationCounts(c.expectations);
          return (
            <li key={c.id} className="flex flex-col gap-2 rounded-lg border border-border bg-bg-surface px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">{c.name}</span>
                <Badge mono>{c.scope}</Badge>
                <span className={`inline-flex items-center gap-1 text-xs font-medium ${view.className}`}>
                  <I size={14} />
                  {t(`common.caseStatus.${c.status}`)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
                <span>
                  {t("evalsTab.cases.expectationSummary", {
                    mustFind,
                    mustNot,
                    both: mustFind > 0 && mustNot > 0 ? "yes" : "no",
                  })}
                </span>
                <span>
                  {c.latest
                    ? t("evalsTab.cases.latest", {
                        found: c.latest.found,
                        total: c.latest.must_find_total,
                        flagged: c.latest.false_positives,
                      })
                    : t("evalsTab.cases.noResult")}
                </span>
                <span className="ml-auto flex items-center gap-2">
                  {confirmId === c.id ? (
                    <>
                      <span role="alert">{t("evalsTab.cases.deletePrompt", { name: c.name })}</span>
                      <Button kind="danger" size="sm" loading={del.isPending} onClick={() => void remove(c.id)}>
                        {t("evalsTab.cases.deleteConfirm")}
                      </Button>
                      <Button kind="ghost" size="sm" onClick={() => setConfirmId(null)}>
                        {t("evalsTab.cases.deleteKeep")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        kind="ghost"
                        size="sm"
                        icon="Edit"
                        aria-label={t("evalsTab.cases.editAria", { name: c.name })}
                        onClick={(e) => {
                          trigger.current = e.currentTarget;
                          setEditing(c);
                        }}
                      >
                        {t("evalsTab.cases.edit")}
                      </Button>
                      <Button
                        kind="ghost"
                        size="sm"
                        icon="Trash"
                        aria-label={t("evalsTab.cases.deleteAria", { name: c.name })}
                        onClick={() => {
                          setDeleteError(false);
                          setConfirmId(c.id);
                        }}
                      >
                        {t("evalsTab.cases.delete")}
                      </Button>
                    </>
                  )}
                </span>
              </div>
              {deleteError && confirmId === c.id && (
                <p role="alert" className="m-0 text-xs text-crit">
                  {t("evalsTab.cases.deleteFailed")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {editing && (
        <EvalCaseModal
          mode="edit"
          evalCase={editing}
          onClose={() => setEditing(null)}
          onReturnFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
