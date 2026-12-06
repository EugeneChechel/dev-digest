import { useTranslations } from "next-intl";
import { Markdown } from "@devdigest/ui";
import type { OnboardingArchitecture } from "@devdigest/shared";
import { MermaidDiagram } from "@/components/mermaid-diagram";

/** Architecture overview: narrative, facts, strict-mode diagram and the same structure as text. */
export function ArchitectureCard({ architecture }: { architecture: OnboardingArchitecture }) {
  const t = useTranslations("onboarding");
  const { narrative, facts, diagram, components, connections } = architecture;
  const hasDiagram = diagram.trim().length > 0;
  return (
    <div className="flex flex-col gap-4 text-sm text-text-secondary">
      {narrative && <Markdown>{narrative}</Markdown>}

      <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="text-text-muted">{t("architecture.languages")}</dt>
        <dd className="m-0">
          {facts.languages.map((l) => `${l.language} (${l.files})`).join(", ")}
        </dd>
        {facts.package_manager && (
          <>
            <dt className="text-text-muted">{t("architecture.packageManager")}</dt>
            <dd className="m-0 font-mono">{facts.package_manager}</dd>
          </>
        )}
        <dt className="text-text-muted">{t("architecture.topLevelDirs")}</dt>
        <dd className="m-0 font-mono">{facts.top_level_dirs.join(", ")}</dd>
        <dt className="text-text-muted">{t("architecture.entryPoints")}</dt>
        <dd className="m-0 font-mono">{facts.entry_points.join(", ")}</dd>
      </dl>

      {hasDiagram ? (
        <figure className="m-0 overflow-x-auto" aria-label={t("architecture.diagram")}>
          <MermaidDiagram chart={diagram} />
        </figure>
      ) : (
        <p className="m-0 text-text-muted">{t("architecture.noDiagram")}</p>
      )}

      {components.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-text-primary">{t("architecture.components")}</h3>
          <ul className="m-0 list-disc pl-5">
            {components.map((c) => (
              <li key={`${c.kind}:${c.name}`}>
                <span className="font-mono">{c.name}</span> ({c.kind})
              </li>
            ))}
          </ul>
        </div>
      )}
      {connections.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-text-primary">{t("architecture.connections")}</h3>
          <ul className="m-0 list-disc pl-5">
            {connections.map((c) => (
              <li key={`${c.from}->${c.to}`} className="font-mono">
                {c.from} → {c.to}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
