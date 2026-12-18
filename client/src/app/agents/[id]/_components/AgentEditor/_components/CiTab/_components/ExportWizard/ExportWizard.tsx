/* ExportWizard — Target → Preview → Configure → Install (M6-export-to-ci). All wizard state lives
   here; the step components are presentational. Editing the workflow and then changing an option
   asks before the generated workflow replaces the edit. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent, CiPostAs, CiTrigger } from "@devdigest/shared";
import { CI_DEFAULT_TRIGGERS } from "@/lib/ci";
import { saveBlob } from "@/lib/download";
import { useRepos } from "@/lib/hooks/core";
import { useCiPreview, useDownloadCiZip, useExportToCi } from "@/lib/hooks/ci";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { WIZARD_STEPS } from "./constants";
import { toggleTrigger } from "./helpers";
import { ConfigureStep } from "./_components/ConfigureStep";
import { InstallStep } from "./_components/InstallStep";
import { PreviewStep } from "./_components/PreviewStep";
import { TargetStep } from "./_components/TargetStep";

interface Props {
  agent: Agent;
  onClose: () => void;
  onReturnFocus?: () => void;
}

export function ExportWizard({ agent, onClose, onReturnFocus }: Props) {
  const t = useTranslations("ci");
  const anchorRef = React.useRef<HTMLDivElement>(null);

  const [step, setStep] = React.useState(0);
  const [repo, setRepo] = React.useState("");
  const [triggers, setTriggers] = React.useState<CiTrigger[]>([...CI_DEFAULT_TRIGGERS]);
  const [postAs, setPostAs] = React.useState<CiPostAs>("github_review");
  const [workflowDraft, setWorkflowDraft] = React.useState<string | null>(null);

  const repos = useRepos();
  const preview = useCiPreview(agent.id, { repo, triggers, post_as: postAs }, step >= 1 && repo !== "");
  const openPr = useExportToCi(agent.id);
  const zip = useDownloadCiZip(agent.id);
  const pending = openPr.isPending || zip.isPending;
  // While an export runs the wizard stays open, so the PR link or the download is not lost.
  const close = () => {
    if (!pending) onClose();
  };
  useFocusTrap(anchorRef, onReturnFocus, close);

  /** Runs `apply` unless the user declines to lose their workflow edit. */
  const change = (apply: () => void) => {
    if (workflowDraft !== null) {
      if (!window.confirm(t("exportWizard.configure.confirmReplace"))) return;
      setWorkflowDraft(null);
    }
    apply();
  };

  const exportInput = (action: "open_pr" | "files") => ({
    repo,
    triggers,
    post_as: postAs,
    target: "gha" as const,
    action,
    workflow: workflowDraft ?? undefined,
  });
  const onOpenPr = () => {
    zip.reset();
    openPr.mutate(exportInput("open_pr"));
  };
  const onZip = () => {
    openPr.reset();
    zip.mutate(exportInput("files"), { onSuccess: (blob) => saveBlob(blob, "devdigest-ci.zip") });
  };

  const previewReady = preview.isSuccess;
  const draftBlank = workflowDraft !== null && workflowDraft.trim() === "";
  const canContinue = step === 0 ? repo !== "" : step === 1 ? previewReady && !draftBlank : true;
  const labels = WIZARD_STEPS.map((k) => t(`exportWizard.steps.${k}`));
  const stepKey = WIZARD_STEPS[step]!;
  const done = openPr.isSuccess || zip.isSuccess;

  return (
    <Modal
      width={860}
      title={t("exportWizard.title")}
      subtitle={t("exportWizard.subtitle", { agentName: agent.name })}
      onClose={close}
      footer={
        <div className="flex justify-end gap-2">
          {done ? (
            <Button kind="primary" onClick={onClose}>
              {t("exportWizard.close")}
            </Button>
          ) : (
            <>
              <Button kind="ghost" onClick={step === 0 ? onClose : () => setStep(step - 1)} disabled={pending}>
                {step === 0 ? t("exportWizard.cancel") : t("exportWizard.back")}
              </Button>
              {step < WIZARD_STEPS.length - 1 && (
                <Button kind="primary" disabled={!canContinue} onClick={() => setStep(step + 1)}>
                  {t("exportWizard.continue")}
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      <div ref={anchorRef} className="flex flex-col gap-5 p-6">
        <ExportWizardSteps step={step} labels={labels} />
        <p className="sr-only" aria-live="polite">
          {t("exportWizard.stepAnnouncement", { step: step + 1, total: WIZARD_STEPS.length, label: labels[step]! })}
        </p>
        {stepKey === "target" && (
          <TargetStep
            repos={(repos.data ?? []).map((r) => r.full_name)}
            repo={repo}
            onRepo={(next) => change(() => setRepo(next))}
          />
        )}
        {stepKey === "preview" && (
          <PreviewStep
            files={preview.data?.files}
            loading={preview.isPending}
            error={preview.isError ? preview.error.message : null}
            onRetry={() => void preview.refetch()}
            workflowDraft={workflowDraft}
            onWorkflowChange={setWorkflowDraft}
          />
        )}
        {stepKey === "configure" && (
          <ConfigureStep
            triggers={triggers}
            postAs={postAs}
            onToggleTrigger={(trigger) => change(() => setTriggers(toggleTrigger(triggers, trigger)))}
            onPostAs={(next) => change(() => setPostAs(next))}
          />
        )}
        {stepKey === "install" && (
          <InstallStep
            repo={repo}
            fileCount={preview.data?.files.length ?? null}
            pending={pending}
            prError={openPr.isError ? openPr.error.message : null}
            zipError={zip.isError ? zip.error.message : null}
            prDone={openPr.isSuccess ? { url: openPr.data.pr_url } : null}
            zipDone={zip.isSuccess}
            onOpenPr={onOpenPr}
            onZip={onZip}
          />
        )}
      </div>
    </Modal>
  );
}
