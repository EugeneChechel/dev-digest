/* /repos/:repoId/conventions — Conventions Extractor (SPEC-20). Stored candidates + scan state
   (polling lives in the hook), accept / reject / edit per candidate, bulk actions and the
   Create skill modal. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { ConventionBulkAction, ConventionCandidatePatch, Skill } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { ApiError } from "@/lib/api";
import {
  useBulkCandidates,
  useConventionCandidates,
  useExtractConventions,
  useUpdateCandidate,
} from "@/lib/hooks/conventions";
import { useActiveRepo } from "@/lib/repo-context";
import { notify } from "@/lib/toast";
import { ConventionCard } from "./_components/ConventionCard";
import { CreateSkillModal } from "./_components/CreateSkillModal";
import { FILTERS, SKELETON_COUNT } from "./constants";
import {
  bulkActionsFor,
  counts,
  droppedBreakdown,
  evidenceRef,
  filterCandidates,
  scanErrorKey,
  scanErrorProvider,
  scanTime,
  type CandidateFilter,
} from "./helpers";

const BANNER = "flex flex-wrap items-center gap-3 rounded-lg border border-border bg-bg-surface px-4 py-3 text-sm";

export function ConventionsView({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  const format = useFormatter();
  const { repos, reposLoaded } = useActiveRepo();
  const pickRepo = !repoId || repoId === "_";

  const query = useConventionCandidates(repoId, { enabled: !pickRepo });
  const extract = useExtractConventions(repoId);
  const update = useUpdateCandidate(repoId);
  const bulk = useBulkCandidates(repoId);

  const [filter, setFilter] = React.useState<CandidateFilter>("all");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [replaced, setReplaced] = React.useState(false);
  const [announce, setAnnounce] = React.useState("");
  const createWrap = React.useRef<HTMLSpanElement>(null);
  // Id of the latest stored scan when the request was sent (null: none yet); compares ids, never clocks.
  const scanIdAtRequest = React.useRef<string | null>(null);

  const data = query.data;
  const scan = data?.scan ?? null;
  const repo = reposLoaded ? (repos.find((r) => r.id === repoId) ?? null) : null;
  const fullName = data?.full_name ?? repo?.full_name ?? "";

  // Announce a scan that finished in another tab (running → done / failed while polling).
  const prevStatus = React.useRef<string | null>(null);
  React.useEffect(() => {
    const status = scan?.status ?? null;
    if (prevStatus.current === "running" && status === "done") {
      setAnnounce(t("page.liveRegion.found", { count: scan?.kept ?? 0 }));
    } else if (prevStatus.current === "running" && status === "failed") {
      setAnnounce(t(scanErrorKey(scan?.error) as never, { provider: "" } as never));
    }
    prevStatus.current = status;
  }, [scan?.status, scan?.kept, scan?.error, t]);

  const crumb = [{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }];
  const shell = (body: React.ReactNode) => <AppShell crumb={crumb}>{body}</AppShell>;

  if (pickRepo) return shell(<RepoNotFound />);
  // A failed background refetch keeps the page (and unsaved edits); the full-page error is for "no data".
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) return shell(<RepoNotFound />);
    if (!data) return shell(<ErrorState title={t("page.loadError")} onRetry={() => void query.refetch()} />);
  }
  if (query.isLoading || !data) {
    return shell(
      <div className="flex flex-col gap-4 p-6" aria-busy="true" data-testid="conventions-skeleton">
        {Array.from({ length: SKELETON_COUNT }, (_, i) => (
          <Skeleton key={i} height={160} />
        ))}
      </div>,
    );
  }

  const candidates = data.candidates;
  const c = counts(candidates);
  const visible = filterCandidates(candidates, filter);
  const bulkShown = bulkActionsFor(c);
  const running = scan?.status === "running";
  const scanning = extract.isPending || running;
  const acceptedAll = candidates.filter((x) => x.status === "accepted");
  const gitRef = evidenceRef(scan, repo?.default_branch ?? "main");
  const dropped = scan ? droppedBreakdown(scan.dropped) : null;

  const startScan = () => {
    setReplaced(false);
    scanIdAtRequest.current = scan?.id ?? null;
    extract.mutate(undefined, {
      onSuccess: (res) => setAnnounce(t("page.liveRegion.found", { count: res.scan?.kept ?? 0 })),
      onError: (err) => {
        if (err instanceof ApiError && err.code === "conventions_scan_running") return;
        setAnnounce(errorMessage(err instanceof ApiError ? err : null));
      },
    });
  };

  // Failure of the request, else of the stored latest scan; the old candidates stay visible.
  const requestError = extract.error instanceof ApiError ? extract.error : null;
  // A request error never overrides a newer scan state: a scan running elsewhere (the page polls),
  // or another scan stored after the request was sent (its id differs). `conventions_scan_running` is not a failure.
  const requestFailed =
    extract.isError &&
    requestError?.code !== "conventions_scan_running" &&
    !running &&
    !(scan && scan.id !== scanIdAtRequest.current);
  const failedKey = requestFailed
    ? scanErrorKey(requestError?.code, requestError?.status)
    : scan?.status === "failed"
      ? scanErrorKey(scan.error)
      : null;
  const failedProvider = requestFailed ? scanErrorProvider(requestError?.details) : "";

  function errorMessage(err: ApiError | null): string {
    const key = scanErrorKey(err?.code, err?.status);
    return t(key as never, { provider: scanErrorProvider(err?.details) } as never);
  }

  const decide = async (id: string, patch: ConventionCandidatePatch) => {
    setReplaced(false);
    try {
      await update.mutateAsync({ id, patch });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setReplaced(true);
      throw err;
    }
  };

  const runBulk = (action: ConventionBulkAction) => {
    setReplaced(false);
    bulk.mutate(action);
  };

  const created = (skill: Skill) => {
    setModalOpen(false);
    notify.success(t("toast.created", { name: skill.name }), [
      { label: t("toast.openSkill"), href: `/skills/${skill.id}` },
      { label: t("toast.linkAgent"), href: "/agents" },
    ]);
  };

  const subtitle =
    scan?.status === "done"
      ? t("page.subtitleDone", {
          count: scan.sampled_files,
          time: format.relativeTime(...scanTime(scan.finished_at ?? scan.started_at)),
        })
      : t("page.subtitle");

  const scanButton = (
    <Button
      kind={scan ? "secondary" : "primary"}
      size={scan ? "sm" : "md"}
      icon={scan ? "RefreshCw" : "Play"}
      loading={scanning}
      disabled={scanning}
      onClick={startScan}
    >
      {scanning ? t("page.scanning") : scan ? t("page.rescan") : t("page.runExtraction")}
    </Button>
  );

  const liveRegion = (
    <div role="status" aria-live="polite" className="sr-only">
      {announce}
    </div>
  );

  // ---- No scan yet ----
  if (!scan && candidates.length === 0) {
    return shell(
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        {liveRegion}
        <h1 className="m-0 text-xl font-semibold text-text-primary">
          {t("page.headingPrefix")}
          <span className="font-mono">{fullName || t("page.repoFallback")}</span>
        </h1>
        {failedKey && (
          <FailedBanner text={failMessage(failedKey, failedProvider)} onRetry={startScan} disabled={scanning} />
        )}
        <EmptyState
          icon="ListChecks"
          title={t("page.empty.title")}
          body={t("page.empty.body")}
        />
        <div className="flex justify-center">{scanButton}</div>
      </div>,
    );
  }

  function failMessage(key: string, provider: string) {
    return (
      <>
        {t(key as never, { provider } as never)}
        {key === "errors.no_api_key" && (
          <>
            {" "}
            <Link href="/settings/api-keys" className="text-accent-text hover:underline">
              {t("errors.no_api_key_link")}
            </Link>
          </>
        )}
      </>
    );
  }

  return shell(
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-6">
      {liveRegion}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold text-text-primary">
            {t("page.headingPrefix")}
            <span className="font-mono">{fullName || t("page.repoFallback")}</span>
          </h1>
          <p className="m-0 text-sm text-text-secondary">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {scanButton}
          <span ref={createWrap}>
            <Button kind="primary" size="sm" icon="Plus" disabled={acceptedAll.length === 0} onClick={() => setModalOpen(true)}>
              {t("page.createSkill")}
            </Button>
          </span>
        </div>
      </header>

      {running && (
        <div role="status" className={BANNER}>
          {t("page.scanningBanner")}
        </div>
      )}
      {failedKey && (
        <FailedBanner text={failMessage(failedKey, failedProvider)} onRetry={startScan} disabled={scanning} />
      )}
      {data.stale && (
        <div role="status" className={`${BANNER} border-warn`}>
          <div className="flex flex-1 flex-col gap-1">
            <strong className="text-text-primary">{t("page.stale.title")}</strong>
            <span className="text-text-secondary">{t("page.stale.body")}</span>
          </div>
          <Button kind="secondary" size="sm" disabled={scanning} onClick={startScan}>
            {t("page.rescan")}
          </Button>
        </div>
      )}
      {scan?.index_status && scan.index_status !== "full" && (
        <div role="status" className={`${BANNER} border-warn`}>
          <div className="flex flex-col gap-1">
            <strong className="text-text-primary">{t("page.degraded.title", { status: scan.index_status })}</strong>
            <span className="text-text-secondary">{t("page.degraded.body")}</span>
          </div>
        </div>
      )}
      {dropped && dropped.total > 0 && (
        <details className="text-sm text-text-secondary">
          <summary className="cursor-pointer">{t("page.dropped.summary", { count: dropped.total })}</summary>
          <ul className="m-0 mt-1 list-disc pl-5">
            {dropped.reasons.map((r) => (
              <li key={r.reason}>{t(`page.dropped.${r.reason}`, { count: r.count })}</li>
            ))}
          </ul>
        </details>
      )}
      {replaced && (
        <div role="status" className={BANNER}>
          {t("page.replaced")}
        </div>
      )}
      {bulk.isError && (
        <p role="alert" className="m-0 text-sm text-crit">
          {t("card.actionFailed")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-text-secondary">{t("page.counter", { accepted: c.accepted, total: c.all })}</span>
        <div role="group" aria-label={t("page.filter.label")} className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <Button key={f} kind="tertiary" size="sm" active={filter === f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`page.filter.${f}`, { count: c[f] })}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          {bulkShown.decide && (
            <>
              <Button kind="secondary" size="sm" disabled={bulk.isPending} onClick={() => runBulk("accept_pending")}>
                {t("page.bulk.acceptAll", { count: c.pending })}
              </Button>
              <Button kind="secondary" size="sm" disabled={bulk.isPending} onClick={() => runBulk("reject_pending")}>
                {t("page.bulk.rejectAll")}
              </Button>
            </>
          )}
          {bulkShown.deselect && (
            <Button kind="secondary" size="sm" disabled={bulk.isPending} onClick={() => runBulk("reset_accepted")}>
              {t("page.bulk.deselectAll")}
            </Button>
          )}
        </div>
      </div>

      {candidates.length === 0 ? (
        scan?.status === "done" ? <p className="m-0 text-sm text-text-secondary">{t("page.noCandidates")}</p> : null
      ) : visible.length === 0 ? (
        <p className="m-0 text-sm text-text-secondary">{t("page.noMatches")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((cand) => (
            <ConventionCard
              key={cand.id}
              candidate={cand}
              fullName={fullName}
              gitRef={gitRef}
              onDecide={(status) => decide(cand.id, { status })}
              onSaveRule={(rule) => decide(cand.id, { rule })}
            />
          ))}
        </div>
      )}

      {modalOpen && (
        <CreateSkillModal
          repoId={repoId}
          fullName={fullName}
          accepted={acceptedAll}
          onReturnFocus={() => createWrap.current?.querySelector("button")?.focus()}
          onClose={() => setModalOpen(false)}
          onCreated={created}
        />
      )}
    </div>,
  );
}

function FailedBanner({ text, onRetry, disabled }: { text: React.ReactNode; onRetry: () => void; disabled: boolean }) {
  const t = useTranslations("conventions");
  return (
    <div role="alert" className={`${BANNER} border-crit`}>
      <div className="flex flex-1 flex-col gap-1">
        <strong className="text-text-primary">{t("page.extractionFailed")}</strong>
        <span className="text-text-secondary">{text}</span>
      </div>
      <Button kind="secondary" size="sm" disabled={disabled} onClick={onRetry}>
        {t("page.retry")}
      </Button>
    </div>
  );
}
