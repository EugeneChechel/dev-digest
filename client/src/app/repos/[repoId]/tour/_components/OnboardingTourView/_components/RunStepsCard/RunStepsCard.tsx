import { useTranslations } from "next-intl";
import type { OnboardingRunStep } from "@devdigest/shared";
import { CopyButton } from "../CopyButton";

/** How to run: numbered steps, each command verbatim in monospace with its own copy button. */
export function RunStepsCard({ steps }: { steps: OnboardingRunStep[] }) {
  const t = useTranslations("onboarding");
  if (steps.length === 0) return <p className="m-0 text-sm text-text-muted">{t("run.empty")}</p>;
  return (
    <ol className="m-0 flex list-decimal flex-col gap-3 pl-5 text-sm">
      {steps.map((s, i) => (
        <li key={`${s.step}:${s.command}`}>
          <div className="mb-1 text-text-secondary">
            {t(`run.step.${s.step}`)} · <span className="font-mono text-text-muted">{s.source}</span>
          </div>
          <div className="flex items-center gap-2">
            <pre className="m-0 flex-1 overflow-x-auto rounded bg-code-bg px-3 py-2 font-mono text-[13px] text-text-primary">
              <code>{s.command}</code>
            </pre>
            <CopyButton
              text={s.command}
              label={t("run.copyCommand", { n: i + 1 })}
              ariaLabel={t("run.copyCommand", { n: i + 1 })}
              iconOnly
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
