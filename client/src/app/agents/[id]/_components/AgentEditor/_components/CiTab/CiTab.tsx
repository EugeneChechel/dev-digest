/* CiTab — where the agent runs in CI (M6-export-to-ci): installations, the "Fail CI on" gate,
   the agent's latest CI runs and the Export Wizard. Shows stored data only; the CI Runs page
   is where GitHub is queried. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { CiRunsTable } from "@/components/ci-runs-table";
import { CI_FAIL_ON_VALUES, CI_PROVIDER } from "@/lib/ci";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { useCiInstallations, useCiRuns } from "@/lib/hooks/ci";
import { ExportWizard } from "./_components/ExportWizard";

/** Latest runs shown on the tab. */
const RECENT_RUNS = 10;

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const [wizardOpen, setWizardOpen] = React.useState(false);
  const addRef = React.useRef<HTMLSpanElement>(null);
  const installations = useCiInstallations(agent.id);
  const runs = useCiRuns(agent.id);
  const update = useUpdateAgent();

  const providerOk = agent.provider === CI_PROVIDER;
  // While the save is in flight show what the user picked; on failure this falls back to the stored value.
  const gate: CiFailOn = update.isPending ? (update.variables?.patch.ci_fail_on ?? agent.ci_fail_on) : agent.ci_fail_on;

  return (
    <div className="flex flex-col gap-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-base font-semibold text-text-primary">{t("tab.heading")}</h2>
          <p className="m-0 text-sm text-text-secondary">{t("tab.subtitle")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span ref={addRef}>
            <Button kind="primary" icon="Plus" disabled={!providerOk} onClick={() => setWizardOpen(true)}>
              {t("tab.addToCi")}
            </Button>
          </span>
          {!providerOk && <span className="max-w-xs text-right text-xs text-text-secondary">{t("tab.providerReason")}</span>}
        </div>
      </header>

      <section aria-label={t("tab.installationsTitle")} className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold text-text-primary">{t("tab.installationsTitle")}</h3>
        {installations.isError ? (
          <p role="alert" className="m-0 text-sm text-crit">{t("tab.loadError")}</p>
        ) : installations.data && installations.data.length === 0 ? (
          <div className="rounded-lg border border-border bg-bg-elevated p-4 text-sm">
            <div className="font-medium text-text-primary">{t("tab.empty")}</div>
            <div className="text-text-secondary">{t("tab.emptyBody")}</div>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {(installations.data ?? []).map((inst) => (
              <li
                key={inst.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-bg-elevated px-3 py-2 text-sm"
              >
                <span className="font-mono text-text-primary">{inst.repo}</span>
                <span className="font-mono text-xs text-text-secondary">{t("tab.version", { version: inst.workflow_version })}</span>
                <span className="text-text-secondary">
                  {inst.last_run_status ? t(`runs.status.${inst.last_run_status}`) : t("tab.waiting")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold text-text-primary">{t("tab.gate.title")}</legend>
        <p className="m-0 text-xs text-text-secondary">{t("tab.gate.hint")}</p>
        <div className="flex flex-wrap gap-4">
          {CI_FAIL_ON_VALUES.map((value) => (
            <label key={value} className="flex cursor-pointer items-center gap-2 text-sm text-text-primary">
              <input
                type="radio"
                name="ci-fail-on"
                value={value}
                checked={gate === value}
                disabled={update.isPending}
                onChange={() => update.mutate({ id: agent.id, patch: { ci_fail_on: value } })}
              />
              {t(`tab.gate.options.${value}`)}
            </label>
          ))}
        </div>
        {update.isSuccess && (
          <p role="status" className="m-0 text-xs text-text-secondary">{t("tab.gate.saved")}</p>
        )}
      </fieldset>

      <section aria-label={t("tab.recentRuns")} className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="m-0 text-sm font-semibold text-text-primary">{t("tab.recentRuns")}</h3>
          <Link href="/ci-runs" className="text-sm text-accent-text hover:underline">
            {t("tab.viewAll")}
          </Link>
        </div>
        {runs.isError ? (
          <p role="alert" className="m-0 text-sm text-crit">{t("tab.loadError")}</p>
        ) : runs.data && runs.data.length === 0 ? (
          <p className="m-0 text-sm text-text-secondary">{t("tab.noRuns")}</p>
        ) : (
          <CiRunsTable runs={(runs.data ?? []).slice(0, RECENT_RUNS)} />
        )}
      </section>

      {wizardOpen && (
        <ExportWizard
          agent={agent}
          onClose={() => setWizardOpen(false)}
          onReturnFocus={() => addRef.current?.querySelector("button")?.focus()}
        />
      )}
    </div>
  );
}
