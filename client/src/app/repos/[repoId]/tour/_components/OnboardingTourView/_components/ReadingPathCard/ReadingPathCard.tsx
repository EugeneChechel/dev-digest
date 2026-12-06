import { useTranslations } from "next-intl";
import type { OnboardingRankSignal, OnboardingReadingItem } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { PathText } from "../PathText";

/** Guided reading: files in API order, numbered from 1, each with its "why" line or factual reason. */
export function ReadingPathCard({
  items,
  fullName,
  sha,
  rankSignal,
}: {
  items: OnboardingReadingItem[];
  fullName: string | null;
  sha: string;
  rankSignal: OnboardingRankSignal;
}) {
  const t = useTranslations("onboarding");
  if (items.length === 0) return <p className="m-0 text-sm text-text-muted">{t("reading.empty")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {items.map((r) => (
          <li key={r.path} className="flex flex-col gap-1 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="tnum text-text-muted">{r.position}.</span>
              {fullName ? (
                <a
                  href={githubBlobUrl(fullName, sha, r.path)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  <PathText path={r.path} />
                </a>
              ) : (
                <PathText path={r.path} />
              )}
            </div>
            <span className="text-text-secondary">
              {r.why ??
                t("reading.reason", {
                  position: r.reason.rank_position,
                  importedBy: r.reason.imported_by,
                })}
            </span>
          </li>
        ))}
      </ol>
      <p className="m-0 text-xs text-text-muted">
        {rankSignal === "import_graph"
          ? t("reading.rankedByImportGraph")
          : t("reading.rankedByImportGraphAndHotness")}
      </p>
    </div>
  );
}
