import { useTranslations } from "next-intl";
import type { OnboardingCriticalPath } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { PathText } from "../PathText";

/** Critical paths: file, factual reason, optional model line, and an "Open" link pinned to the indexed SHA. */
export function CriticalPathsCard({
  items,
  fullName,
  sha,
}: {
  items: OnboardingCriticalPath[];
  fullName: string | null;
  sha: string;
}) {
  const t = useTranslations("onboarding");
  if (items.length === 0) return <p className="m-0 text-sm text-text-muted">{t("critical.empty")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {items.map((c) => (
        <li key={c.path} className="flex flex-col gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <PathText path={c.path} />
            {fullName && (
              <a
                href={githubBlobUrl(fullName, sha, c.path)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("critical.open", { path: c.path })}
                className="text-accent-text hover:underline"
              >
                {t("actions.open")}
              </a>
            )}
          </div>
          <span className="text-text-secondary">
            {t(`critical.reason.${c.kind}`, {
              endpoints: c.reason.endpoints,
              crons: c.reason.crons,
              imports: c.reason.imports,
              importedBy: c.reason.imported_by,
            })}
          </span>
          {c.note && <span className="text-text-primary">{c.note}</span>}
        </li>
      ))}
    </ul>
  );
}
