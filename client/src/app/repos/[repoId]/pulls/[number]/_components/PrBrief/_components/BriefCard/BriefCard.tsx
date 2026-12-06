"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, Skeleton } from "@devdigest/ui";
import type { PrBriefRecord } from "@devdigest/shared";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { usePullDetail } from "@/lib/hooks/core";
import { buildDiffDeepLink } from "@/lib/pr-deep-link";
import { generationErrorKey, isPrFile, staleKeys } from "./helpers";
import { BriefStatus } from "./_components/BriefStatus";
import { RiskRow } from "./_components/RiskRow";

const CARD = "bg-bg-elevated border border-border rounded-lg p-4 flex flex-col gap-3";
const SECTION_LABEL = "text-xs font-semibold uppercase tracking-wide text-text-muted mb-1.5";

function BriefBody({ brief, prId }: { brief: PrBriefRecord; prId: string }) {
  const t = useTranslations("brief.card");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const files = usePullDetail(prId).data?.files ?? [];

  const openFile = (file: string, line?: number) =>
    router.push(buildDiffDeepLink(pathname, new URLSearchParams(search?.toString() ?? ""), file, line));

  return (
    <>
      <p className="m-0 text-sm text-text-primary leading-relaxed">{brief.summary}</p>

      <div>
        <div className={SECTION_LABEL}>{t("risks")}</div>
        {brief.risks.length === 0 ? (
          <span className="text-sm text-text-muted">{t("noRisks")}</span>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {brief.risks.map((r, i) => (
              <RiskRow key={`${r.title}:${i}`} risk={r} isPrFile={(p) => isPrFile(files, p)} onOpenFile={(p) => openFile(p)} />
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className={SECTION_LABEL}>{t("focus")}</div>
        {brief.review_focus.length === 0 ? (
          <span className="text-sm text-text-muted">{t("noFocus")}</span>
        ) : (
          <ol className="m-0 pl-5 flex flex-col gap-1 text-sm text-text-secondary">
            {brief.review_focus.map((f, i) => (
              <li key={`${f.file}:${f.line}:${i}`}>
                <button
                  type="button"
                  onClick={() => openFile(f.file, f.line)}
                  className="text-left break-all rounded cursor-pointer bg-transparent border-0 p-0 text-inherit focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="font-mono text-text-primary">
                    {f.file}:{f.line}
                  </span>
                  {" — "}
                  {f.reason}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <BriefStatus inputs={brief.inputs} metadata={brief.metadata} />
    </>
  );
}

/** PR Brief block of the Overview tab: generate, show, regenerate; every state announced politely. */
export function BriefCard({ prId }: { prId: string }) {
  const t = useTranslations("brief.card");
  const q = usePrBrief(prId);
  const generate = useGenerateBrief(prId);
  const brief = q.data?.brief ?? null;
  const pending = generate.isPending;
  const err = generate.isError ? generationErrorKey(generate.error) : null;

  const staleShown = !!brief && brief.metadata.stale;
  const live = pending ? t("live.generating") : generate.isError ? t("live.failed") : generate.isSuccess ? t("live.generated") : "";

  return (
    <div className={CARD}>
      <div className="flex items-center gap-2">
        <Icon.Layers size={14} className="text-text-muted" aria-hidden />
        <span className="text-xs font-bold uppercase tracking-wider text-text-muted">{t("title")}</span>
        <div className="ml-auto flex items-center gap-2">
          {brief && (
            <Button
              kind="ghost"
              size="sm"
              icon="RefreshCw"
              aria-label={pending && !staleShown ? t("generating") : t("regenerate")}
              title={pending && !staleShown ? t("generating") : t("regenerate")}
              loading={pending}
              disabled={pending}
              onClick={() => generate.mutate()}
            >
              {pending && !staleShown ? t("generating") : null}
            </Button>
          )}
        </div>
      </div>

      <span role="status" aria-live="polite" className="sr-only">
        {live}
      </span>

      {staleShown && (
        <div className="flex flex-wrap items-center gap-2">
          {staleKeys(brief.metadata.stale_reasons).map((k) => (
            <Badge key={k} color="var(--warn)" bg="var(--warn-bg)">
              {t(k)}
            </Badge>
          ))}
          <Button size="sm" disabled={pending} loading={pending} onClick={() => generate.mutate()}>
            {pending ? t("generating") : t("regenerate")}
          </Button>
        </div>
      )}

      {err && (
        <div role="alert" className="text-sm text-crit flex flex-wrap items-center gap-2">
          <span>{t(`errors.${err.key}`, err.values)}</span>
          {err.settingsLink && (
            <Link href="/settings" className="underline focus-visible:outline focus-visible:outline-2">
              {t("errors.settingsLink")}
            </Link>
          )}
        </div>
      )}

      {!brief && !q.isLoading && !q.isError && (
        <div className="flex flex-col items-start gap-3 text-sm text-text-secondary">
          <span>{t("description")}</span>
          <Button size="sm" icon="Layers" disabled={pending} loading={pending} onClick={() => generate.mutate()}>
            {pending ? t("generating") : t("generate")}
          </Button>
        </div>
      )}

      {q.isLoading || (pending && !brief) ? (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton height={48} />
          <Skeleton height={64} />
          <Skeleton height={64} />
        </div>
      ) : q.isError && !brief ? (
        <div className="flex items-center gap-3 text-sm text-text-secondary">
          <span>{t("loadError")}</span>
          <Button size="sm" onClick={() => q.refetch()}>
            {t("retry")}
          </Button>
        </div>
      ) : brief ? (
        <BriefBody brief={brief} prId={prId} />
      ) : null}
    </div>
  );
}
