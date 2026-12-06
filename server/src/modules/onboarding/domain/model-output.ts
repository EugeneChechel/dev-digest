import { z } from 'zod';
import {
  OnboardingDifficulty,
  type OnboardingCriticalPath,
  type OnboardingFirstTask,
  type OnboardingReadingItem,
  type OnboardingReason,
} from '@devdigest/shared';
import { isStructuredOutputError } from '@devdigest/reviewer-core';
import { FIRST_TASKS_MAX, TEXT_LIMITS } from '../constants.js';

/** The only parts taken from the model. Lenient shape: grounding drops bad items later. */
export const TourModelOutput = z.object({
  architecture_narrative: z.string().nullable(),
  critical_path_lines: z.array(z.object({ path: z.string(), line: z.string() })),
  reading_path_lines: z.array(z.object({ path: z.string(), why: z.string() })),
  first_tasks: z.array(
    z.object({
      title: z.string(),
      scope: z.string(),
      difficulty: z.string(),
      description: z.string(),
    }),
  ),
});
export type TourModelOutput = z.infer<typeof TourModelOutput>;

/** Any breach of the model text limits makes the whole output invalid. */
export function validateModelText(out: TourModelOutput): { ok: true } | { ok: false } {
  const L = TEXT_LIMITS;
  const tooLong =
    (out.architecture_narrative?.length ?? 0) > L.narrative ||
    out.critical_path_lines.some((x) => x.line.length > L.line) ||
    out.reading_path_lines.some((x) => x.why.length > L.line) ||
    out.first_tasks.some((t) => t.title.length > L.taskTitle || t.description.length > L.taskDescription);
  return tooLong ? { ok: false } : { ok: true };
}

export interface MergeInput {
  critical: Omit<OnboardingCriticalPath, 'note'>[];
  reading: Omit<OnboardingReadingItem, 'why'>[];
  /** Indexed file paths, to ground task scopes. */
  indexedPaths: readonly string[];
}

export interface MergedText {
  narrative: string | null;
  critical: OnboardingCriticalPath[];
  reading: OnboardingReadingItem[];
  tasks: OnboardingFirstTask[];
}

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim();
  return t.length > 0 ? t : null;
};

/**
 * Attach model text to the already-selected items. Lines bind by path to the selection;
 * unknown paths are dropped; selection and order never change (AC-50, AC-51).
 */
export function mergeModelText(out: TourModelOutput, input: MergeInput): MergedText {
  const notes = new Map<string, string>();
  for (const l of out.critical_path_lines) if (!notes.has(l.path)) notes.set(l.path, l.line);
  const whys = new Map<string, string>();
  for (const l of out.reading_path_lines) if (!whys.has(l.path)) whys.set(l.path, l.why);

  const paths = new Set(input.indexedPaths);
  const validScope = (scope: string): boolean => {
    const s = scope.trim().replace(/\/+$/, '');
    if (!s) return false;
    if (paths.has(s)) return true;
    const prefix = `${s}/`;
    return input.indexedPaths.some((p) => p.startsWith(prefix));
  };
  const difficulty = (d: string) => OnboardingDifficulty.safeParse(d);

  const tasks: OnboardingFirstTask[] = [];
  for (const t of out.first_tasks) {
    if (tasks.length >= FIRST_TASKS_MAX) break;
    const diff = difficulty(t.difficulty);
    const title = clean(t.title);
    const description = clean(t.description);
    if (!diff.success || !validScope(t.scope) || !title || !description) continue;
    tasks.push({ title, scope: t.scope.trim().replace(/\/+$/, ''), difficulty: diff.data, description });
  }

  return {
    narrative: clean(out.architecture_narrative),
    critical: input.critical.map((c) => ({ ...c, note: clean(notes.get(c.path)) })),
    reading: input.reading.map((r) => ({ ...r, why: clean(whys.get(r.path)) })),
    tasks,
  };
}

/** A shape or schema failure of the model is `model_output_invalid`; any other error is `model_failed`. */
export function classifyModelError(err: unknown): Extract<OnboardingReason, 'model_failed' | 'model_output_invalid'> {
  return isStructuredOutputError(err) ? 'model_output_invalid' : 'model_failed';
}
