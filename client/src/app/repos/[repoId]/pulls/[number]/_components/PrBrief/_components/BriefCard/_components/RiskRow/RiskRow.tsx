"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import { RISK_ICON } from "@/lib/risk-kinds";
import { SEVERITY_TEXT_CLASS } from "../../constants";

/** One risk of the brief: kind icon, title, severity as text, first file. Model text is plain text. */
export function RiskRow({ risk }: { risk: BriefRisk }) {
  const t = useTranslations("brief.card");
  const I = Icon[RISK_ICON[risk.kind]];
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
      <I size={13} className="text-text-muted self-center shrink-0" aria-hidden />
      <span className="text-text-primary font-medium">{risk.title}</span>
      <span className={`text-xs font-semibold ${SEVERITY_TEXT_CLASS[risk.severity]}`}>
        {t(`severity.${risk.severity}`)}
      </span>
      <span className="font-mono text-xs text-text-muted break-all">{risk.file_refs[0]}</span>
    </li>
  );
}
