/* InstallStep — open a PR or download a zip. Both actions are disabled while a request runs,
   so one click sends one export. Errors show the API's reason as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { CI_SECRET_NAME } from "@/lib/ci";
import { isGithubUrl } from "@/lib/github-urls";

interface Props {
  repo: string;
  fileCount: number | null;
  pending: boolean;
  prError: string | null;
  zipError: string | null;
  /** Set after a successful PR export; the PR URL may be null. */
  prDone: { url: string | null } | null;
  zipDone: boolean;
  onOpenPr: () => void;
  onZip: () => void;
}

export function InstallStep({ repo, fileCount, pending, prError, zipError, prDone, zipDone, onOpenPr, onZip }: Props) {
  const t = useTranslations("ci");
  const done = prDone !== null || zipDone;

  return (
    <div className="flex flex-col gap-4">
      {fileCount !== null && (
        <div className="text-sm text-text-secondary">
          <div className="font-medium text-text-primary">{t("exportWizard.install.summaryTitle")}</div>
          {t("exportWizard.install.summaryBody", { count: fileCount, repo })}
        </div>
      )}
      {done ? (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-border bg-ok-bg p-3 text-sm text-text-primary">
          {prDone && (
            <div>
              <div className="font-medium">{t("exportWizard.install.prOpened")}</div>
              {isGithubUrl(prDone.url) && (
                <a href={prDone.url} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
                  {t("exportWizard.install.prLink")}
                </a>
              )}
            </div>
          )}
          {zipDone && <div className="font-medium">{t("exportWizard.install.zipDone")}</div>}
          <div>{t("exportWizard.install.secretReminder", { key: CI_SECRET_NAME })}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Button kind="primary" icon="GitPullRequest" loading={pending} disabled={pending} onClick={onOpenPr}>
              {t("exportWizard.install.openPr")}
            </Button>
            <span className="text-xs text-text-secondary">{t("exportWizard.install.openPrDesc", { repo })}</span>
          </div>
          <div className="flex flex-col gap-1">
            <Button kind="secondary" icon="FileText" disabled={pending} onClick={onZip}>
              {t("exportWizard.install.zip")}
            </Button>
            <span className="text-xs text-text-secondary">{t("exportWizard.install.zipDesc")}</span>
          </div>
        </div>
      )}
      {!done && (prError || zipError) && (
        <div role="alert" className="whitespace-pre-wrap break-words rounded-lg border border-border bg-crit-bg p-3 text-sm text-crit">
          <div className="font-medium">
            {prError ? t("exportWizard.install.exportError") : t("exportWizard.install.zipError")}
          </div>
          {prError ?? zipError}
          {prError && (
            <div className="mt-2">
              <Button kind="secondary" size="sm" disabled={pending} onClick={onOpenPr}>
                {t("exportWizard.retry")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
