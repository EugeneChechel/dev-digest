/* ColumnsView — one column per agent in launch order (SPEC-24 AC-31…AC-37, AC-44, AC-69, AC-74).
   Header: name, model, status in words, duration, cost, score. Body by status: findings, error,
   "Interrupted" or nothing. Footer: View trace in every status. The block scrolls sideways inside
   itself once columns would be narrower than 220 px. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, CircularScore, Icon, SEV, type Severity } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { HoverHint } from "@/components/hover-hint";
import { formatDuration, formatUsd, NO_VALUE } from "@/lib/format";
import { elapsedMs, findingLocation } from "../../helpers";

interface Props {
  columns: AgentColumn[];
  ranAt: string;
  now: number;
  /** Disables the Cancel buttons while a cancel request is in flight. */
  cancelling: boolean;
  onOpenTrace: (runId: string) => void;
  onCancel: (runId: string) => void;
}

export function ColumnsView({ columns, ranAt, now, cancelling, onOpenTrace, onCancel }: Props) {
  return (
    <div className="relative overflow-x-auto px-7 pb-6 pt-5">
      <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-3">
        {columns.map((c) => (
          <ColumnCard
            key={c.run_id}
            column={c}
            ranAt={ranAt}
            now={now}
            cancelling={cancelling}
            onOpenTrace={onOpenTrace}
            onCancel={onCancel}
          />
        ))}
      </div>
    </div>
  );
}

function ColumnCard({
  column: c,
  ranAt,
  now,
  cancelling,
  onOpenTrace,
  onCancel,
}: Omit<Props, "columns"> & { column: AgentColumn }) {
  const t = useTranslations("runs");
  const running = c.status === "running";
  const timing = running
    ? t("page.elapsed", { duration: formatDuration(elapsedMs(ranAt, now)) })
    : `${formatDuration(c.duration_ms)} · ${formatUsd(c.cost_usd)}`;

  return (
    <section
      aria-label={c.agent_name}
      className="flex min-w-[220px] flex-col overflow-hidden rounded-lg border border-border bg-bg-elevated"
    >
      <div className="border-b border-border p-3">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <HoverHint text={c.agent_name} focusable>
              <div className="truncate text-[12.5px] font-semibold">{c.agent_name}</div>
            </HoverHint>
            <div className="mono tnum truncate text-[10.5px] text-text-muted">{c.model ?? NO_VALUE}</div>
            <div className="mono tnum text-[10.5px] text-text-muted">
              <span className="font-semibold text-text-secondary">{t(`page.status.${c.status}`)}</span>
              {" · "}
              {timing}
            </div>
          </div>
          {c.score != null ? (
            <CircularScore score={c.score} size={32} stroke={3.5} />
          ) : (
            <span className="tnum text-xs text-text-muted" aria-label={t("page.score", { score: NO_VALUE })}>
              {NO_VALUE}
            </span>
          )}
        </div>
        {running && (
          <div className="mt-2">
            <Button kind="ghost" size="sm" disabled={cancelling} onClick={() => onCancel(c.run_id)}>
              {t("page.cancel")}
              <span className="sr-only"> {c.agent_name}</span>
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <ColumnBody column={c} />
      </div>

      <div className="flex items-center justify-between border-t border-border bg-bg-surface px-3 py-2">
        <button
          type="button"
          onClick={() => onOpenTrace(c.run_id)}
          className="mono cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary underline-offset-2 hover:text-accent-text hover:underline"
        >
          {t("viewTrace")}
          <span className="sr-only"> {c.agent_name}</span>
        </button>
        {c.status === "done" && (
          <span className="text-[11px] text-text-muted">{t("column.findingsCount", { count: c.findings.length })}</span>
        )}
      </div>
    </section>
  );
}

function ColumnBody({ column: c }: { column: AgentColumn }) {
  const t = useTranslations("runs");
  if (c.status === "failed") {
    // Provider text is rendered as text only (AC-75); a run cut short by an API restart has none.
    return <p className="break-words text-xs text-crit">{c.error || t("page.interrupted")}</p>;
  }
  if (c.status !== "done") return null;
  if (c.findings.length === 0) return <p className="text-xs text-text-muted">{t("column.noFindings")}</p>;
  return (
    <>
      {c.findings.map((f) => {
        const sev = SEV[f.severity as Severity];
        const SevIcon = sev ? Icon[sev.icon] : null;
        const location = findingLocation(f);
        return (
          <HoverHint key={f.id} text={`${f.title} — ${location}`} focusable className="flex w-full min-w-0">
            <div
              className="min-w-0 flex-1 rounded-md border-l-2 bg-bg-surface px-2.5 py-2"
              // fua-allow: FUA-S2 severity colour is looked up at runtime
              style={{ borderLeftColor: sev?.c }}
            >
              <div className="flex items-center gap-1.5">
                {/* fua-allow: FUA-S2 severity colour is looked up at runtime */}
                {SevIcon && <SevIcon size={12} style={{ color: sev?.c, flexShrink: 0 }} />}
                <span className="sr-only">{sev?.label ?? f.severity}: </span>
                <span className="truncate text-xs font-semibold">{f.title}</span>
              </div>
              <div className="mono mt-1 truncate text-[10.5px] text-text-muted">{location}</div>
            </div>
          </HoverHint>
        );
      })}
    </>
  );
}
