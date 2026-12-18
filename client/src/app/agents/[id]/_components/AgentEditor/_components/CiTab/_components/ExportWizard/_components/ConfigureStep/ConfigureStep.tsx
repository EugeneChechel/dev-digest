/* ConfigureStep — triggers and how the review is posted. Native checkboxes and radios. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiPostAs, CiTrigger } from "@devdigest/shared";
import { CI_POST_AS, CI_TRIGGERS } from "@/lib/ci";

interface Props {
  triggers: CiTrigger[];
  postAs: CiPostAs;
  onToggleTrigger: (trigger: CiTrigger) => void;
  onPostAs: (postAs: CiPostAs) => void;
}

export function ConfigureStep({ triggers, postAs, onToggleTrigger, onPostAs }: Props) {
  const t = useTranslations("ci");
  return (
    <div className="flex flex-col gap-5">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium text-text-primary">{t("exportWizard.configure.triggerLabel")}</legend>
        <p className="m-0 text-xs text-text-secondary">{t("exportWizard.configure.triggerHint")}</p>
        {CI_TRIGGERS.map((trigger) => {
          const on = triggers.includes(trigger);
          return (
            <label key={trigger} className="flex cursor-pointer items-center gap-2 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={on}
                disabled={on && triggers.length === 1}
                onChange={() => onToggleTrigger(trigger)}
              />
              <span>{t(`exportWizard.configure.triggers.${trigger}`)}</span>
              <span className="font-mono text-xs text-text-muted">{trigger}</span>
            </label>
          );
        })}
      </fieldset>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium text-text-primary">{t("exportWizard.configure.postAsLabel")}</legend>
        {CI_POST_AS.map((value, i) => (
          <label key={value} className="flex cursor-pointer items-center gap-2 text-sm text-text-primary">
            <input type="radio" name="ci-post-as" value={value} checked={postAs === value} onChange={() => onPostAs(value)} />
            <span>{t(`exportWizard.configure.postAs.${value}`)}</span>
            {i === 0 && <span className="text-xs text-ok">{t("exportWizard.configure.recommended")}</span>}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1 text-sm text-text-secondary">
        <p className="m-0">{t("exportWizard.configure.blockHint")}</p>
        <p className="m-0">{t("exportWizard.configure.forksHint")}</p>
      </div>
    </div>
  );
}
