/* AgentPicker — the agent choice shared by the Run Review popover and the Configure run page
   (SPEC-24). Ticks start from the agents until the user changes something; the component starts the
   run itself and opens the result: the multi-agent run page for two or more agents, the PR's Agent
   runs tab for one. Opening it and the estimates cause no model call (NFR-2). */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { formatDuration, formatUsd } from "@/lib/format";
import { useAgents } from "@/lib/hooks/agents";
import { useRunEstimates } from "@/lib/hooks/multi-agent";
import { usePrActiveRuns, useRunReview } from "@/lib/hooks/reviews";
import { MAX_AGENTS_PER_RUN } from "@/lib/multi-agent";
import { hasEstimate, isSelectAllState, runBlock, selectAllIds, totalEstimate } from "./helpers";

export interface AgentPickerProps {
  /** `popover` (Run Review menu) shows no descriptions; `page` (Configure run) does. */
  variant: "popover" | "page";
  repoId: string;
  /** Chosen PR; null while none is chosen (the run button stays disabled). */
  prId: string | null;
  prNumber: number | null;
  /** Fired the moment a run is requested. */
  onRunStart?: () => void;
  /** Fired with the run ids once the request succeeded (before navigating). */
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the request settles, success or error. */
  onRunSettled?: () => void;
}

export function AgentPicker({ variant, repoId, prId, prNumber, onRunStart, onRunsStarted, onRunSettled }: AgentPickerProps) {
  const t = useTranslations("runs");
  const router = useRouter();
  const agentsQuery = useAgents();
  const estimatesQuery = useRunEstimates();
  const active = usePrActiveRuns(prId);
  const run = useRunReview();
  const inFlight = React.useRef(false);
  // null = the user has not touched the ticks yet, so they follow the agents list.
  const [picked, setPicked] = React.useState<string[] | null>(null);

  const agents = agentsQuery.data ?? [];
  const selected = picked ?? selectAllIds(agents);
  const estimates = estimatesQuery.data;
  const estimateOf = (id: string) => estimates?.find((e) => e.agent_id === id);
  const total = totalEstimate(selected, estimates);
  const block = runBlock(selected.length, prId != null, run.isPending);
  const agentsTabHref = `/repos/${repoId}/pulls/${prNumber}?tab=findings`;

  const toggle = (id: string) =>
    setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const start = async () => {
    if (!prId || block || inFlight.current) return;
    inFlight.current = true;
    onRunStart?.();
    try {
      const res = await run.mutateAsync({ prId, agentIds: selected });
      onRunsStarted?.(res.runs.map((r) => r.run_id));
      router.push(res.multi_agent_run_id ? `/repos/${repoId}/multi-agent/${res.multi_agent_run_id}` : agentsTabHref);
    } catch {
      // The error is shown from run.error; the ticks stay as they are (AC-14).
    } finally {
      inFlight.current = false;
      onRunSettled?.();
    }
  };

  if (agentsQuery.isSuccess && agents.length === 0) {
    return (
      <div className="flex flex-col gap-2 p-4 text-sm text-text-secondary">
        <span>{t("picker.empty.title")}</span>
        <Link href="/agents" className="font-semibold text-accent-text hover:underline">
          {t("picker.empty.cta")}
        </Link>
      </div>
    );
  }

  const single = selected.length === 1 ? agents.find((a) => a.id === selected[0]) : undefined;
  const label =
    selected.length === 0
      ? t("picker.selectAgent")
      : selected.length > 1
        ? t("picker.runMulti", { count: selected.length })
        : variant === "page"
          ? t("picker.runOnePage")
          : t("picker.runOne", { name: single?.name ?? "" });

  return (
    <div className="flex flex-col">
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
          <legend className="float-left p-0 text-[11px] font-bold uppercase tracking-wider text-text-muted">
            {t("picker.heading")}
          </legend>
          <button
            type="button"
            onClick={() => setPicked(isSelectAllState(selected, agents) ? [] : selectAllIds(agents))}
            className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-accent-text"
          >
            {isSelectAllState(selected, agents) ? t("picker.clear") : t("picker.selectAll")}
          </button>
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {agents.map((a) => {
            const e = estimateOf(a.id);
            return (
              <li key={a.id}>
                <label className="flex cursor-pointer items-start gap-2.5 px-3.5 py-2 hover:bg-bg-hover">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-accent"
                    checked={selected.includes(a.id)}
                    onChange={() => toggle(a.id)}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-text-primary">
                      {a.name}
                      {!a.enabled && <span className="text-[11px] font-normal text-text-muted">{t("picker.disabled")}</span>}
                    </span>
                    {variant === "page" && a.description && (
                      <span className="text-xs text-text-secondary">{a.description}</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[10.5px] text-text-muted">
                    {hasEstimate(e)
                      ? t("picker.estimate", { duration: formatDuration(e.duration_ms), cost: formatUsd(e.cost_usd) })
                      : t("picker.noEstimate")}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="flex flex-col gap-2 border-t border-border px-3.5 py-2.5">
        {selected.length > MAX_AGENTS_PER_RUN && (
          <p className="m-0 text-xs text-warn">{t("picker.tooMany", { max: MAX_AGENTS_PER_RUN })}</p>
        )}
        {total && (
          <p className="m-0 text-xs text-text-secondary">
            {t("picker.total", { duration: formatDuration(total.durationMs), cost: formatUsd(total.costUsd) })}
            {selected.length > 1 && ` · ${t("picker.fanOut")}`}
            <span className="text-text-muted"> · {t("picker.fromPastRuns")}</span>
            {total.notIncluded > 0 && (
              <span className="text-text-muted"> · {t("picker.notIncluded", { count: total.notIncluded })}</span>
            )}
          </p>
        )}
        {(active.data?.length ?? 0) > 0 && prNumber != null && (
          <p className="m-0 text-xs text-text-secondary">
            {t("picker.runInProgress")}{" "}
            <Link href={agentsTabHref} className="font-semibold text-accent-text hover:underline">
              {t("picker.openAgentRuns")}
            </Link>
          </p>
        )}
        {run.isError && (
          <p role="alert" className="m-0 text-xs text-crit">
            {run.error instanceof Error ? run.error.message : t("picker.startError")}
          </p>
        )}
        <Button
          kind="primary"
          size="sm"
          icon={selected.length > 1 ? "Users" : "Play"}
          disabled={block != null}
          loading={run.isPending}
          onClick={() => void start()}
        >
          {label}
        </Button>
      </div>
    </div>
  );
}
