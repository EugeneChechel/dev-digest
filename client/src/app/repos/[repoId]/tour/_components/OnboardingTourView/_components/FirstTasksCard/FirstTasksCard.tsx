import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { OnboardingFirstTask, OnboardingTourStatus } from "@devdigest/shared";

/** First tasks: title, scope, description and difficulty as text; explicit empty states. */
export function FirstTasksCard({
  tasks,
  status,
}: {
  tasks: OnboardingFirstTask[];
  status: OnboardingTourStatus;
}) {
  const t = useTranslations("onboarding");
  if (tasks.length === 0) {
    return (
      <p className="m-0 text-sm text-text-muted">
        {status === "skeleton" ? t("tasks.skeleton") : t("tasks.empty")}
      </p>
    );
  }
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {tasks.map((k) => (
        <li key={k.title} className="flex flex-col gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-text-primary">{k.title}</span>
            <Badge>{t(`tasks.difficulty.${k.difficulty}`)}</Badge>
          </div>
          <span className="text-text-muted">
            {t("tasks.scope")}: <span className="font-mono">{k.scope}</span>
          </span>
          <span className="text-text-secondary">{k.description}</span>
        </li>
      ))}
    </ul>
  );
}
