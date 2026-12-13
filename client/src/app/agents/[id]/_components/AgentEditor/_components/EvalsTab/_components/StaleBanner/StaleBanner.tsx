/* StaleBanner — the agent config or the eval set changed since the last finished run (SPEC-22 AC-30). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";

export function StaleBanner({ onRun, disabled }: { onRun: () => void; disabled: boolean }) {
  const t = useTranslations("eval");
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-warn-bg px-4 py-3 text-sm text-text-primary"
    >
      <Icon.AlertTriangle size={16} className="text-warn" />
      <span className="flex-1">{t("evalsTab.stale.banner")}</span>
      <Button kind="secondary" size="sm" disabled={disabled} onClick={onRun}>
        {t("evalsTab.stale.run")}
      </Button>
    </div>
  );
}
