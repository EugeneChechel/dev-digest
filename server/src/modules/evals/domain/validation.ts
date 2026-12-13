import type { EvalExpectation } from '@devdigest/shared';
import {
  EVAL_FILE_MAX,
  EVAL_MAX_LINE_SPAN,
  EVAL_MAX_EXPECTATIONS,
  EVAL_NAME_MAX,
  EVAL_NOTES_MAX,
} from '../constants.js';
import { locationInDiff } from './draft.js';

/** First broken rule of the "Case validation" table (AC-14). */
export interface CaseViolation {
  field: string;
  message: string;
}

export interface CaseFields {
  name: string;
  notes?: string | null;
  expectations: EvalExpectation[];
}

/** Repo-relative path: no leading `/`, no `..` segment, no `\`. */
function isRepoRelative(file: string): boolean {
  if (file.startsWith('/') || file.includes('\\')) return false;
  return !file.split('/').includes('..');
}

/**
 * Check a case against the "Case validation" table. `inputDiff` is the frozen
 * diff the expectations must point into. Returns the first violation, or null.
 */
export function validateCase(input: CaseFields, inputDiff: string): CaseViolation | null {
  const name = input.name.trim();
  if (name.length < 1 || name.length > EVAL_NAME_MAX) {
    return { field: 'name', message: `name must be 1-${EVAL_NAME_MAX} characters` };
  }
  if (input.notes != null && input.notes.length > EVAL_NOTES_MAX) {
    return { field: 'notes', message: `notes must be at most ${EVAL_NOTES_MAX} characters` };
  }
  const exps = input.expectations;
  if (exps.length < 1 || exps.length > EVAL_MAX_EXPECTATIONS) {
    return { field: 'expectations', message: `expectations must have 1-${EVAL_MAX_EXPECTATIONS} items` };
  }
  for (const [i, e] of exps.entries()) {
    const at = `expectations[${i}]`;
    if (e.file.length < 1 || e.file.length > EVAL_FILE_MAX || !isRepoRelative(e.file)) {
      return {
        field: `${at}.file`,
        message: `file must be 1-${EVAL_FILE_MAX} characters, repo-relative`,
      };
    }
    if (!Number.isInteger(e.start_line) || e.start_line < 1) {
      return { field: `${at}.start_line`, message: 'start_line must be an integer of at least 1' };
    }
    if (!Number.isInteger(e.end_line) || e.end_line < e.start_line) {
      return { field: `${at}.end_line`, message: 'end_line must be an integer not below start_line' };
    }
    if (e.end_line - e.start_line > EVAL_MAX_LINE_SPAN) {
      return {
        field: `${at}.end_line`,
        message: `end_line must be at most ${EVAL_MAX_LINE_SPAN} lines past start_line`,
      };
    }
    if (!locationInDiff(inputDiff, e)) {
      return {
        field: `${at}.file`,
        message: 'the lines must share a changed line of a file in the case input diff',
      };
    }
  }
  return null;
}

/**
 * A `must_find` and a `must_not_flag` of one case on the same file with line
 * ranges that share a line. Returns the two indexes, or null.
 */
export function findOverlap(
  expectations: EvalExpectation[],
): { mustFind: number; mustNotFlag: number } | null {
  for (const [i, a] of expectations.entries()) {
    if (a.kind !== 'must_find') continue;
    for (const [j, b] of expectations.entries()) {
      if (b.kind !== 'must_not_flag' || a.file !== b.file) continue;
      if (a.start_line <= b.end_line && b.start_line <= a.end_line) {
        return { mustFind: i, mustNotFlag: j };
      }
    }
  }
  return null;
}
