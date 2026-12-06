"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useClipboard } from "./use-clipboard";

/** Copies `text`; shows "Copied" or "Couldn’t copy" for 2 s. `ariaLabel` names icon-only use. */
export function CopyButton({
  text,
  label,
  ariaLabel,
  disabled,
  iconOnly,
}: {
  text: string;
  label: string;
  ariaLabel?: string;
  disabled?: boolean;
  iconOnly?: boolean;
}) {
  const t = useTranslations("onboarding");
  const { state, copy } = useClipboard();
  const feedback = state === "copied" ? t("actions.copied") : state === "failed" ? t("actions.copyFailed") : null;
  const visible = feedback ?? label;
  return (
    <span className="inline-flex items-center">
      <Button
        kind="ghost"
        size="sm"
        icon={state === "copied" ? "Check" : "Copy"}
        disabled={disabled}
        aria-label={iconOnly && !feedback ? ariaLabel ?? label : undefined}
        onClick={() => void copy(text)}
      >
        {iconOnly && !feedback ? undefined : visible}
      </Button>
      <span role="status" className="sr-only">
        {feedback}
      </span>
    </span>
  );
}
