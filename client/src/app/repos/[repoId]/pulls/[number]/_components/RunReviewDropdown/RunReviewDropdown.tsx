/* RunReviewDropdown — the "Run Review" button with its own popover (SPEC-24). The vendored
   Dropdown closes on every item click and has no Escape, so the popover is local: a click outside
   or Escape closes it (Escape returns focus to the button). It holds the shared AgentPicker and two
   links: Configure run… (this PR chosen) and Configure agents…. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { AgentPicker } from "@/components/agent-picker";

export function RunReviewDropdown({
  prId,
  prNumber = null,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  /** PR number, for the "Configure run…" link and the Agent runs tab. */
  prNumber?: number | null;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Fired the moment a run is kicked off (before it completes). */
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const params = useParams<{ repoId: string }>();
  const repoId = params?.repoId ?? "";
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation();
    setOpen(false);
    triggerRef.current?.querySelector("button")?.focus();
  };

  const linkClass =
    "flex items-center gap-2 border-t border-border px-3.5 py-2 text-xs text-text-muted hover:bg-bg-hover";

  return (
    <div ref={rootRef} className="relative inline-block" onKeyDown={onKeyDown}>
      <span
        ref={triggerRef}
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        className={warnMerged ? "opacity-60" : undefined}
      >
        <Button
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          {t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div
          role="dialog"
          aria-label={t("runReview.runReview")}
          className="absolute right-0 top-[calc(100%+6px)] z-30 w-80 overflow-hidden rounded-[10px] border border-border-strong bg-bg-elevated shadow-xl"
        >
          {warnMerged && (
            <div className="flex items-center gap-2 border-b border-border px-3.5 py-2 text-xs text-text-muted">
              <Icon.AlertTriangle size={13} />
              {t("runReview.mergedWarning")}
            </div>
          )}
          <AgentPicker
            variant="popover"
            repoId={repoId}
            prId={prId}
            prNumber={prNumber}
            onRunStart={onRunStart}
            onRunsStarted={(ids) => {
              setOpen(false);
              onRunsStarted?.(ids);
            }}
            onRunSettled={onRunSettled}
          />
          {prNumber != null && (
            <Link href={`/repos/${repoId}/multi-agent?pr=${prNumber}`} className={linkClass} onClick={() => setOpen(false)}>
              <Icon.Users size={13} />
              {t("runReview.configureRun")}
            </Link>
          )}
          <Link href="/agents" className={linkClass} onClick={() => setOpen(false)}>
            <Icon.Settings size={13} />
            {t("runReview.configureAgents")}
          </Link>
        </div>
      )}
    </div>
  );
}
