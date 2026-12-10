import type { ConventionCandidate, Skill } from "@devdigest/shared";
import { SKILL_SLUG_RE } from "@/lib/conventions";
import { SKILL_NAME_MAX } from "@/lib/skill-limits";
import { CHARS_PER_TOKEN, KNOWN_CREATE_ERRORS } from "./constants";

/** Ids checked when the modal opens: accepted candidates that are in no skill yet. */
export function initialChecked(accepted: ConventionCandidate[]): Set<string> {
  return new Set(accepted.filter((c) => !c.skill).map((c) => c.id));
}

function lineRange(c: ConventionCandidate): string {
  if (c.evidence_start_line == null) return c.evidence_path;
  return `${c.evidence_path}:${c.evidence_start_line}-${c.evidence_end_line ?? c.evidence_start_line}`;
}

function byConfidenceThenRule(a: ConventionCandidate, b: ConventionCandidate): number {
  if (b.confidence !== a.confidence) return b.confidence - a.confidence;
  return a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0;
}

/**
 * Default skill body from the checked candidates (SPEC-20 "Default skill body").
 * Categories ordered by their highest confidence (ties by name); rules by confidence, then text.
 */
export function buildDefaultBody(
  name: string,
  texts: { intro: string; detectedIn: string },
  checked: ConventionCandidate[],
): string {
  const groups = new Map<string, ConventionCandidate[]>();
  for (const c of checked) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  const ordered = [...groups.entries()]
    .map(([category, list]) => ({ category, list: [...list].sort(byConfidenceThenRule) }))
    .sort((a, b) => {
      const top = b.list[0]!.confidence - a.list[0]!.confidence;
      if (top !== 0) return top;
      return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
    });
  const sections = ordered.map(({ category, list }) => {
    const rules = list.map((c) => `${c.rule}\n${texts.detectedIn} \`${lineRange(c)}\`.`);
    return `## ${category}\n${rules.join("\n\n")}`;
  });
  return [`# ${name}`, texts.intro, ...sections].join("\n\n") + "\n";
}

/** Skill name: lowercase words joined by single dashes, 1–80 characters. */
export function isSlug(name: string): boolean {
  return name.length >= 1 && name.length <= SKILL_NAME_MAX && SKILL_SLUG_RE.test(name);
}

/** Approximate token count of the body (≈ characters / 4). */
export function approxTokens(body: string): number {
  return Math.ceil(body.length / CHARS_PER_TOKEN);
}

/** True when a skill with this name already exists in the workspace. */
export function nameExists(name: string, skills: Pick<Skill, "name">[] | undefined): boolean {
  const n = name.trim();
  return n.length > 0 && !!skills?.some((s) => s.name === n);
}

/** "Create skill" is enabled when name, description, body and at least one candidate are valid. */
export function canCreate(f: {
  name: string;
  description: string;
  body: string;
  checkedCount: number;
  pending: boolean;
}): boolean {
  return !f.pending && isSlug(f.name.trim()) && f.description.trim().length > 0 && f.body.trim().length > 0 && f.checkedCount > 0;
}

/** True when both sets hold the same ids. */
export function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

/** Message key (namespace `conventions`) for a failed create request; generic when the code is unknown. */
export function createErrorKey(code: string | null | undefined, status?: number): string {
  if (status === 429) return "modal.errors.rate_limited";
  if (code && (KNOWN_CREATE_ERRORS as readonly string[]).includes(code)) return `modal.errors.${code}`;
  return "modal.createFailed";
}
