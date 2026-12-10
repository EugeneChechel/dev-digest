/* ConventionCard — one convention candidate: rule, category, grounded evidence, confidence,
   and the decision controls (Accept / Reject / Undo / Edit rule). All model-derived text is
   rendered as plain text, never HTML or Markdown (SPEC-20 NFR-3). */
"use client";

import React from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { ConventionCandidate, ConventionCandidateStatus } from "@devdigest/shared";
import { CONVENTION_RULE_MAX } from "@/lib/conventions";
import { COPIED_RESET_MS } from "./constants";
import { canSaveRule, evidenceHref, evidenceLabel, percent } from "./helpers";

interface Props {
  candidate: ConventionCandidate;
  fullName: string;
  /** Scan commit SHA, or the default branch when the scan has none. */
  gitRef: string;
  /** Resolve on success, reject on failure (the card shows the failure inline). */
  onDecide: (status: ConventionCandidateStatus) => Promise<unknown>;
  onSaveRule: (rule: string) => Promise<unknown>;
}

const ICON_BTN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

export function ConventionCard({ candidate, fullName, gitRef, onDecide, onSaveRule }: Props) {
  const t = useTranslations("conventions");
  const format = useFormatter();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(candidate.rule);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const { status } = candidate;
  const pct = percent(candidate.confidence);

  React.useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    return () => clearTimeout(id);
  }, [copied]);

  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch {
      setError(t("card.actionFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const decide = (next: ConventionCandidateStatus) => void run(() => onDecide(next));

  const startEdit = () => {
    setDraft(candidate.rule);
    setError(null);
    setEditing(true);
  };
  const cancelEdit = () => {
    setEditing(false);
    setDraft(candidate.rule);
    setError(null);
  };
  const saveEdit = async () => {
    if (busy || !canSaveRule(draft)) return;
    if (await run(() => onSaveRule(draft.trim()))) setEditing(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(candidate.evidence_snippet);
      setCopied(true);
    } catch {
      /* clipboard unavailable: nothing to announce */
    }
  };

  const border =
    status === "accepted" ? "border-ok" : "border-border";

  return (
    <article
      data-testid="convention-card"
      data-status={status}
      className={`flex flex-col gap-3 rounded-lg border bg-bg-surface p-4 ${border}`}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-bg-hover px-2 py-0.5 text-xs font-semibold text-text-secondary">
          <span className="sr-only">{t("card.categoryLabel")}: </span>
          {candidate.category}
        </span>
        {status === "accepted" && (
          <span className="rounded-md bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok">{t("card.badgeAccepted")}</span>
        )}
        {status === "rejected" && (
          <span className="rounded-md bg-bg-hover px-2 py-0.5 text-xs font-semibold text-text-muted">
            {t("card.badgeRejected")}
          </span>
        )}
        {candidate.edited && (
          <span className="rounded-md bg-bg-hover px-2 py-0.5 text-xs text-text-secondary">{t("card.edited")}</span>
        )}
        {candidate.skill && (
          <Link href={`/skills/${candidate.skill.id}`} className="text-xs text-accent-text hover:underline">
            {t("card.inSkill", { name: candidate.skill.name })}
          </Link>
        )}
      </header>

      <div className={status === "rejected" ? "flex flex-col gap-3 opacity-60" : "flex flex-col gap-3"}>
        {editing ? (
          <div className="flex flex-col gap-2">
            <textarea
              aria-label={t("card.ruleLabel")}
              value={draft}
              rows={3}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  cancelEdit();
                } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void saveEdit();
                }
              }}
              className="w-full resize-y rounded-md border border-border-strong bg-bg-elevated p-2 text-sm text-text-primary"
            />
            <div className="flex items-center gap-2">
              <span
                className={`text-xs ${draft.length > CONVENTION_RULE_MAX ? "text-crit" : "text-text-muted"}`}
              >
                {t("card.ruleCounter", { count: draft.length, max: CONVENTION_RULE_MAX })}
              </span>
              <div className="ml-auto flex gap-2">
                <Button kind="secondary" size="sm" onClick={cancelEdit}>
                  {t("card.cancel")}
                </Button>
                <Button kind="primary" size="sm" disabled={busy || !canSaveRule(draft)} onClick={() => void saveEdit()}>
                  {t("card.save")}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="m-0 whitespace-pre-wrap break-words text-sm font-medium text-text-primary">{candidate.rule}</p>
        )}

        <div className="flex flex-col gap-1 rounded-md border border-border bg-code-bg">
          <div className="flex items-center gap-1 border-b border-border px-2 py-1">
            <a
              href={evidenceHref(fullName, gitRef, candidate)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("card.openEvidence", { path: evidenceLabel(candidate) })}
              className="min-w-0 flex-1 truncate font-mono text-xs text-accent-text hover:underline"
            >
              {evidenceLabel(candidate)}
            </a>
            <button type="button" aria-label={t("card.copy")} title={t("card.copy")} className={ICON_BTN} onClick={() => void copy()}>
              <Icon.Copy size={14} />
            </button>
            <a
              href={evidenceHref(fullName, gitRef, candidate)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("card.openEvidence", { path: candidate.evidence_path })}
              className={ICON_BTN}
            >
              <Icon.ExternalLink size={14} />
            </a>
          </div>
          <pre className="m-0 overflow-x-auto p-2 font-mono text-xs text-text-primary">{candidate.evidence_snippet}</pre>
        </div>
        <span role="status" aria-live="polite" className="sr-only">
          {copied ? t("card.copied") : ""}
        </span>

        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <div
            role="meter"
            aria-label={t("card.confidence")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-valuetext={t("card.confidenceText", { percent: format.number(pct / 100, { style: "percent" }) })}
            className="h-1.5 w-32 overflow-hidden rounded-full bg-bg-hover"
          >
            {/* fua-allow: FUA-S2 runtime-computed meter width */}
            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
          <span>{t("card.confidenceText", { percent: format.number(pct / 100, { style: "percent" }) })}</span>
        </div>
      </div>

      {error && (
        <p role="alert" className="m-0 text-xs text-crit">
          {error}
        </p>
      )}

      {!editing && (
        <footer className="flex flex-wrap items-center gap-2">
          {status === "pending" ? (
            <>
              <Button kind="primary" size="sm" icon="Check" disabled={busy} onClick={() => decide("accepted")}>
                {t("card.accept")}
              </Button>
              <Button kind="secondary" size="sm" icon="X" disabled={busy} onClick={() => decide("rejected")}>
                {t("card.reject")}
              </Button>
            </>
          ) : (
            <Button kind="ghost" size="sm" disabled={busy} aria-label={t("card.undoLabel")} onClick={() => decide("pending")}>
              {t("card.undo")}
            </Button>
          )}
          <Button kind="tertiary" size="sm" icon="Edit" disabled={busy} onClick={startEdit}>
            {t("card.edit")}
          </Button>
        </footer>
      )}
    </article>
  );
}
