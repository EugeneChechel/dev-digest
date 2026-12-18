/* TabsView — Tabs + detail (SPEC-24 AC-39…AC-45, AC-66). One tab per agent (name + score, or
   status without a score); the detail shows summary, score, duration, cost, View trace and the
   agent's findings as FindingCards. Tabs are buttons with aria-pressed (the vendored Tabs does
   not expose the selection). The finding to open comes from the parent. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, CircularScore, Markdown } from "@devdigest/ui";
import type { AgentColumn, FindingActionKind } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { HoverHint } from "@/components/hover-hint";
import { formatDuration, formatUsd, NO_VALUE } from "@/lib/format";
import { useFindingAction } from "@/lib/hooks/reviews";

interface Props {
  columns: AgentColumn[];
  /** The chosen agent's column. */
  selected: AgentColumn;
  prId: string;
  repoFullName: string | null;
  /** SHA the run was started on: finding links stay valid when the PR moves on. */
  headSha: string;
  /** Finding opened from "Where agents disagree"; null = all collapsed. */
  expandedFindingId: string | null;
  onSelect: (runId: string) => void;
  onOpenTrace: (runId: string) => void;
}

export function TabsView({
  columns,
  selected: c,
  prId,
  repoFullName,
  headSha,
  expandedFindingId,
  onSelect,
  onOpenTrace,
}: Props) {
  const t = useTranslations("runs");
  const action = useFindingAction();

  return (
    <div className="pb-6">
      <div role="group" aria-label={t("page.agentTabs")} className="relative flex gap-0.5 overflow-x-auto border-b border-border px-7">
        {columns.map((col) => {
          const on = col.run_id === c.run_id;
          return (
            <button
              key={col.run_id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(col.run_id)}
              className={`flex shrink-0 cursor-pointer items-center gap-2 border-0 border-b-2 bg-transparent px-4 py-3 text-[13px] whitespace-nowrap ${
                on ? "border-accent font-semibold text-text-primary" : "border-transparent font-medium text-text-secondary"
              }`}
            >
              <HoverHint text={col.agent_name} focusable>
                <span className="max-w-[160px] truncate">{col.agent_name}</span>
              </HoverHint>
              <span className="tnum text-[11px] font-bold">
                {col.score != null ? col.score : t(`page.status.${col.status}`)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="max-w-[760px] px-7 py-5">
        <div className="mb-4 flex items-center gap-3.5 rounded-lg border border-border border-l-[3px] border-l-accent bg-bg-elevated px-4 py-3.5">
          {c.score != null ? (
            <CircularScore score={c.score} size={44} />
          ) : (
            <span className="tnum w-11 text-center text-sm text-text-muted">{NO_VALUE}</span>
          )}
          <div className="min-w-0 flex-1">
            <HoverHint text={c.agent_name} focusable>
              <div className="truncate text-sm font-semibold">{c.agent_name}</div>
            </HoverHint>
            <div className="mt-1 text-[13px] leading-normal text-text-secondary">
              {c.status === "failed" ? (
                <p className="break-words text-crit">{c.error || t("page.interrupted")}</p>
              ) : c.summary ? (
                <Markdown>{c.summary}</Markdown>
              ) : (
                <span className="text-text-muted">{t("page.noSummary")}</span>
              )}
            </div>
          </div>
          <div className="mono tnum flex flex-col items-end gap-1 text-[11px] text-text-muted">
            <button
              type="button"
              onClick={() => onOpenTrace(c.run_id)}
              className="mono cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary underline-offset-2 hover:text-accent-text hover:underline"
            >
              {t("viewTrace")}
              <span className="sr-only"> {c.agent_name}</span>
            </button>
            <span>{t(`page.status.${c.status}`)}</span>
            <span>
              {t("page.duration")} {formatDuration(c.duration_ms)}
            </span>
            <span>
              {t("page.cost")} {formatUsd(c.cost_usd)}
            </span>
          </div>
        </div>

        {c.status === "done" && c.findings.length === 0 && (
          <p className="text-xs text-text-muted">{t("column.noFindings")}</p>
        )}
        {c.status === "done" && (
          <div className="flex flex-col gap-2.5">
            {c.findings.map((f) => (
              // Remount when the disagreement block asks for this finding, so it starts expanded.
              <FindingCard
                key={`${f.id}:${expandedFindingId === f.id}`}
                f={f}
                defaultExpanded={expandedFindingId === f.id}
                focused={expandedFindingId === f.id}
                repoFullName={repoFullName}
                headSha={headSha}
                prId={prId}
                showLearn
                pending={action.isPending && action.variables?.findingId === f.id}
                onAction={(kind: FindingActionKind, reply?: string) =>
                  action.mutate({ findingId: f.id, action: kind, reply, prId })
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
