/* PreviewStep — every file the export creates. Contents are plain text (<pre> / <textarea>);
   only the file marked `editable` (the workflow) can be changed. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Skeleton } from "@devdigest/ui";
import type { CiFile } from "@devdigest/shared";
import { CI_WORKFLOW_MAX_LENGTH } from "@/lib/ci";

interface Props {
  files: CiFile[] | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  workflowDraft: string | null;
  onWorkflowChange: (text: string) => void;
}

export function PreviewStep({ files, loading, error, onRetry, workflowDraft, onWorkflowChange }: Props) {
  const t = useTranslations("ci");
  const [selected, setSelected] = React.useState<string | null>(null);

  const warning = (
    <p className="m-0 rounded-lg border border-border bg-warn-bg p-3 text-sm text-text-primary">
      {t("exportWizard.preview.visibilityWarning")}
    </p>
  );

  if (error) {
    return (
      <div className="flex flex-col gap-3">
        <div role="alert" className="whitespace-pre-wrap break-words rounded-lg border border-border bg-crit-bg p-3 text-sm text-crit">
          <div className="font-medium">{t("exportWizard.preview.loadError")}</div>
          {error}
        </div>
        <div>
          <Button kind="secondary" size="sm" onClick={onRetry}>
            {t("exportWizard.retry")}
          </Button>
        </div>
      </div>
    );
  }
  if (loading || !files) {
    return (
      <div role="status" aria-busy="true" aria-label={t("exportWizard.preview.generating")} className="flex flex-col gap-3">
        <Skeleton height={28} />
        <Skeleton height={160} />
      </div>
    );
  }

  const current = files.find((f) => f.path === selected) ?? files[0];
  return (
    <div className="flex flex-col gap-3">
      {warning}
      <div className="grid grid-cols-[220px_1fr] gap-3">
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium uppercase text-text-muted">{t("exportWizard.preview.filesLabel")}</div>
          {files.map((f) => (
            <button
              key={f.path}
              type="button"
              aria-current={current?.path === f.path ? "true" : undefined}
              onClick={() => setSelected(f.path)}
              className={`break-all rounded-md border-0 px-2 py-1 text-left font-mono text-xs ${
                current?.path === f.path ? "bg-accent-bg text-accent-text" : "bg-transparent text-text-secondary hover:bg-bg-hover"
              }`}
            >
              {f.path}
              {f.editable && <span className="ml-1 font-sans text-text-muted">({t("exportWizard.preview.editableBadge")})</span>}
            </button>
          ))}
        </div>
        <div className="min-w-0">
          {current &&
            (current.contents === null ? (
              <p className="m-0 text-sm text-text-secondary">{t("exportWizard.preview.sizeOnly", { size: current.size })}</p>
            ) : current.editable ? (
              <>
                <textarea
                  aria-label={t("exportWizard.preview.editLabel", { path: current.path })}
                  value={workflowDraft ?? current.contents}
                  maxLength={CI_WORKFLOW_MAX_LENGTH}
                  rows={16}
                  onChange={(e) => onWorkflowChange(e.target.value)}
                  className="w-full resize-y rounded-md border border-border-strong bg-code-bg p-2 font-mono text-xs text-text-primary"
                />
                {(workflowDraft ?? current.contents).trim() === "" && (
                  <p role="alert" className="m-0 mt-1 text-xs text-crit">
                    {t("exportWizard.preview.emptyWorkflow")}
                  </p>
                )}
              </>
            ) : (
              <pre
                aria-label={t("exportWizard.preview.contentsLabel", { path: current.path })}
                className="m-0 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-code-bg p-2 font-mono text-xs text-text-primary"
              >
                {current.contents}
              </pre>
            ))}
        </div>
      </div>
    </div>
  );
}
