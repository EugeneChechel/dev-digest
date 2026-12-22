/* DisagreementsBlock — "Where agents disagree" under both views (SPEC-24 AC-55…AC-63, AC-69, AC-74).
   Groups come from the server (`run.conflicts`); this block only filters and renders them. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, SEV, Toggle, type Severity } from "@devdigest/ui";
import type { AgentColumn, Conflict, ConflictTake } from "@devdigest/shared";
import { HoverHint } from "@/components/hover-hint";
import { buildDiffDeepLink } from "@/lib/pr-deep-link";
import { findingLocation } from "../../helpers";
import { blockState, isTakeDismissed } from "./helpers";

interface Props {
  columns: AgentColumn[];
  conflicts: Conflict[];
  repoId: string;
  /** PR number for the Files changed link; null until known (the location is then plain text). */
  prNumber: number | null;
  /** Open Tabs + detail at this agent with this finding expanded (null: a take without findings). */
  onOpenTake: (runId: string, findingId: string) => void;
}

export function DisagreementsBlock({ columns, conflicts, repoId, prNumber, onOpenTake }: Props) {
  const t = useTranslations("runs");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const state = blockState(columns, conflicts, onlyConflicts);

  return (
    <section aria-label={t("conflicts.title")} className="px-7 pb-10 pt-2">
      <SectionLabel
        icon="Activity"
        right={
          // The label names the switch: the vendored Toggle has no name of its own.
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            {t("conflicts.onlyConflicts")}
            <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={15} />
          </label>
        }
      >
        {t("conflicts.title")}
      </SectionLabel>

      {state.kind === "waiting" && (
        <p className="text-sm text-text-muted">{t("conflicts.waiting", { count: state.count })}</p>
      )}
      {state.kind === "needTwo" && <p className="text-sm text-text-muted">{t("conflicts.needTwo")}</p>}
      {state.kind === "agree" && <p className="text-sm text-text-muted">{t("conflicts.empty")}</p>}
      {state.kind === "noFindings" && <p className="text-sm text-text-muted">{t("conflicts.noFindings")}</p>}
      {state.kind === "groups" && (
        <div className="flex flex-col gap-2.5">
          {state.groups.map((g) => (
            <Group
              key={`${g.file}:${g.start_line}:${g.end_line}:${g.title}`}
              group={g}
              columns={columns}
              repoId={repoId}
              prNumber={prNumber}
              onOpenTake={onOpenTake}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Group({
  group: g,
  columns,
  repoId,
  prNumber,
  onOpenTake,
}: { group: Conflict } & Omit<Props, "conflicts">) {
  const location = findingLocation(g);
  const href =
    prNumber != null
      ? buildDiffDeepLink(`/repos/${repoId}/pulls/${prNumber}`, new URLSearchParams(), g.file, g.start_line)
      : null;
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-bg-elevated">
      <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
        <Icon.Code size={13} className="shrink-0 text-text-muted" />
        <HoverHint text={location} className="inline-flex min-w-0 max-w-[50%]">
          {href ? (
            <Link href={href} className="mono truncate text-xs hover:text-accent-text hover:underline">
              {location}
            </Link>
          ) : (
            <span className="mono truncate text-xs">{location}</span>
          )}
        </HoverHint>
        <HoverHint text={g.title} focusable className="inline-flex min-w-0 flex-1">
          <span className="ml-1.5 truncate text-[13px] font-semibold">{g.title}</span>
        </HoverHint>
      </div>
      <div className="relative overflow-x-auto">
        <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-px bg-border">
          {g.takes.map((take) => (
            <Take key={take.run_id} take={take} columns={columns} onOpenTake={onOpenTake} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Take({
  take,
  columns,
  onOpenTake,
}: {
  take: ConflictTake;
  columns: AgentColumn[];
  onOpenTake: Props["onOpenTake"];
}) {
  const t = useTranslations("runs");
  const flagged = take.verdict !== "ignored" && take.verdict !== "no_result";
  const sev = flagged ? SEV[take.verdict as Severity] : null;
  const state = flagged
    ? (sev?.label ?? take.verdict)
    : take.verdict === "ignored"
      ? t("conflicts.didNotFlag")
      : t("conflicts.noResult");
  const dismissed = isTakeDismissed(take, columns);
  const firstId = take.finding_ids[0];

  const body = (
    <>
      <HoverHint text={take.persona} focusable className="flex w-full min-w-0">
        <div className="mb-1 truncate text-[11.5px] font-semibold text-text-secondary">{take.persona}</div>
      </HoverHint>
      <div className="mb-1 flex items-center gap-1.5">
        {/* fua-allow: FUA-S2 severity colour is looked up at runtime */}
        <span className="size-[7px] shrink-0 rounded-full bg-text-muted" style={sev ? { background: sev.c } : undefined} />
        <span className={`text-[11px] font-semibold ${flagged ? "uppercase tracking-wide" : "text-text-muted"}`}>{state}</span>
        {dismissed && <span className="text-[11px] font-semibold text-text-muted">· {t("conflicts.dismissed")}</span>}
      </div>
      {flagged && take.note && <div className="break-words text-[11.5px] leading-snug text-text-muted">{take.note}</div>}
    </>
  );
  const cell = `min-w-0 bg-bg-elevated px-3.5 py-2.5 text-left ${dismissed ? "opacity-60" : ""}`;

  return firstId ? (
    <button
      type="button"
      onClick={() => onOpenTake(take.run_id, firstId)}
      aria-label={t("conflicts.takeOf", { agent: take.persona, state })}
      className={`${cell} cursor-pointer border-0 hover:bg-bg-hover`}
    >
      {body}
    </button>
  ) : (
    <div className={cell}>{body}</div>
  );
}
