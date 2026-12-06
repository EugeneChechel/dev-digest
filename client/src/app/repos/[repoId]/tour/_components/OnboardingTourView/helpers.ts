import type { Onboarding, OnboardingReason, Settings } from "@devdigest/shared";
import { FEATURE_MODELS } from "@/lib/feature-models";
import type { RepoIntelState } from "@/lib/hooks/repo-intel";
import { REASON_ORDER, REASON_RECOVERY, type RecoveryAction } from "./constants";

/** Formatter the pure helpers use for every visible string (next-intl `t` in the app). */
export type TextFormatter = (key: string, values?: Record<string, string | number>) => string;

/** First 7 characters of a commit SHA. */
export function sha7(sha: string): string {
  return sha.slice(0, 7);
}

/** The one recovery action to offer: the action of the first reason (table order) that has one. */
export function firstRecoveryAction(
  reasons: readonly OnboardingReason[],
): RecoveryAction | null {
  for (const reason of REASON_ORDER) {
    const action = REASON_RECOVERY[reason];
    if (action && reasons.includes(reason)) return action;
  }
  return null;
}

/** Reasons sorted in Reference-table order (unknown codes last), without duplicates. */
export function orderedReasons(reasons: readonly OnboardingReason[]): OnboardingReason[] {
  const rank = (r: OnboardingReason) => {
    const i = REASON_ORDER.indexOf(r);
    return i === -1 ? REASON_ORDER.length : i;
  };
  return [...new Set(reasons)].sort((a, b) => rank(a) - rank(b));
}

export type IndexWarning =
  | { kind: "none" }
  | { kind: "warn"; status: RepoIntelState["status"] | "missing" }
  | { kind: "unsupportedLanguage" };

/**
 * Warning shown next to Generate. `partial` only because nothing could be indexed
 * (`reason: no_files`) means an unsupported language (no Resync); a missing or
 * non-`full` index is a plain warning.
 */
export function indexWarning(
  state: Pick<RepoIntelState, "status" | "reason"> | null | undefined,
): IndexWarning {
  if (!state) return { kind: "warn", status: "missing" };
  if (state.status === "partial" && state.reason === "no_files") {
    return { kind: "unsupportedLanguage" };
  }
  if (state.status !== "full") return { kind: "warn", status: state.status };
  return { kind: "none" };
}

/** Model named in "Uses one model call (…)": the workspace override, else the registry default. */
export function onboardingModelLabel(settings: Settings | undefined): string {
  const fallback = FEATURE_MODELS.find((m) => m.id === "onboarding")?.defaultModel ?? "";
  return settings?.feature_models?.onboarding?.model ?? fallback;
}

/** Provider named in "No API key for …" when no tour exists yet: the workspace override, else the default. */
export function onboardingProviderLabel(settings: Settings | undefined): string {
  const fallback = FEATURE_MODELS.find((m) => m.id === "onboarding")?.defaultProvider ?? "";
  return settings?.feature_models?.onboarding?.provider ?? fallback;
}

function codeLine(path: string, text: string): string {
  return `\`${path}\` — ${text}`;
}

function criticalText(item: Onboarding["critical_paths"][number], t: TextFormatter): string {
  return (
    item.note ??
    t(`critical.reason.${item.kind}`, {
      endpoints: item.reason.endpoints,
      crons: item.reason.crons,
      imports: item.reason.imports,
      importedBy: item.reason.imported_by,
    })
  );
}

function readingText(item: Onboarding["guided_reading"][number], t: TextFormatter): string {
  return (
    item.why ??
    t("reading.reason", {
      position: item.reason.rank_position,
      importedBy: item.reason.imported_by,
    })
  );
}

/** The whole tour as Markdown (spec Reference "Markdown export"). Pure: text comes from `t`. */
export function tourToMarkdown(tour: Onboarding, repoFullName: string, t: TextFormatter): string {
  const m = tour.metadata;
  const arch = tour.architecture_overview;
  const out: string[] = [];
  out.push(`# ${t("markdown.title", { repo: repoFullName })}`);
  out.push(
    t("markdown.meta", {
      status: t(`status.${m.status}`),
      indexed: m.files_indexed,
      total: m.files_total,
      sha: sha7(m.indexed_sha),
    }),
  );

  out.push(`## ${t("sections.architecture")}`);
  if (arch.narrative) out.push(arch.narrative);
  if (arch.diagram.trim()) out.push("```mermaid\n" + arch.diagram.trim() + "\n```");
  out.push(
    arch.components.length
      ? arch.components.map((c) => `- ${c.name} (${c.kind})`).join("\n")
      : t("markdown.none"),
  );

  out.push(`## ${t("sections.critical")}`);
  out.push(
    tour.critical_paths.length
      ? tour.critical_paths
          .map((c, i) => `${i + 1}. ${codeLine(c.path, criticalText(c, t))}`)
          .join("\n")
      : t("markdown.none"),
  );

  out.push(`## ${t("sections.run")}`);
  out.push(
    tour.how_to_run.length
      ? tour.how_to_run
          .map((s, i) => `${i + 1}. ${t(`run.step.${s.step}`)}\n\n   \`\`\`sh\n   ${s.command}\n   \`\`\``)
          .join("\n")
      : t("run.empty"),
  );

  out.push(`## ${t("sections.reading")}`);
  out.push(
    tour.guided_reading.length
      ? tour.guided_reading
          .map((r) => `${r.position}. ${codeLine(r.path, readingText(r, t))}`)
          .join("\n")
      : t("markdown.none"),
  );

  out.push(`## ${t("sections.tasks")}`);
  out.push(
    tour.first_tasks.length
      ? tour.first_tasks
          .map(
            (k) =>
              `- **${k.title}** (${t(`tasks.difficulty.${k.difficulty}`)}) — ${k.scope}: ${k.description}`,
          )
          .join("\n")
      : m.status === "skeleton"
        ? t("tasks.skeleton")
        : t("tasks.empty"),
  );

  return out.join("\n\n") + "\n";
}
