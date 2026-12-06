"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import { RISK_ICON } from "@/lib/risk-kinds";
import { SEVERITY_TEXT_CLASS } from "../../constants";

interface RiskRowProps {
  risk: BriefRisk;
  /** True when the path is part of this PR's diff. */
  isPrFile: (path: string) => boolean;
  /** Open the path in Files changed (called only for PR files). */
  onOpenFile: (path: string) => void;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

/** One risk of the brief: collapsed summary row, expandable to explanation and all file refs. Model text is plain text. */
export function RiskRow({ risk, isPrFile, onOpenFile }: RiskRowProps) {
  const t = useTranslations("brief.card");
  const [open, setOpen] = React.useState(false);
  const [missing, setMissing] = React.useState<string | null>(null);
  const I = Icon[RISK_ICON[risk.kind]];
  const panelId = React.useId();

  const openPath = (path: string) => {
    if (isPrFile(path)) {
      setMissing(null);
      onOpenFile(path);
    } else {
      setMissing(path);
    }
  };

  return (
    <li className="text-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`w-full text-left flex flex-wrap items-baseline gap-x-2 gap-y-0.5 bg-transparent border-0 p-0 cursor-pointer rounded ${FOCUS}`}
      >
        <I size={13} className="text-text-muted self-center shrink-0" aria-hidden />
        <span className="text-text-primary font-medium">{risk.title}</span>
        <span className={`text-xs font-semibold ${SEVERITY_TEXT_CLASS[risk.severity]}`}>
          {t(`severity.${risk.severity}`)}
        </span>
        <span className="font-mono text-xs text-text-muted break-all">{risk.file_refs[0]}</span>
      </button>
      {open && (
        <div id={panelId} className="mt-1.5 pl-5 flex flex-col gap-1.5">
          <p className="m-0 text-text-secondary leading-relaxed">{risk.explanation}</p>
          <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
            {risk.file_refs.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => openPath(path)}
                  className={`font-mono text-xs text-left break-all bg-transparent border-0 p-0 cursor-pointer rounded text-text-primary underline ${FOCUS}`}
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
          {missing && (
            <span role="status" className="text-xs text-text-muted">
              {t("fileNotInPr")}
            </span>
          )}
        </div>
      )}
    </li>
  );
}
