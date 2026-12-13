import { cutCodePoints } from '../../_shared/text.js';
import { EVAL_ERROR_TEXT_MAX } from '../constants.js';

/** Redaction of error text before it is stored or logged (AC-64). */

const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\b[A-Za-z0-9_-]{32,}\b/g,
];

// Windows drive paths and POSIX absolute paths with at least two segments.
// A `/` right after a word char, `.`, `:` or `/` belongs to a URL or a relative path.
const PATH_PATTERNS: RegExp[] = [
  /\b[A-Za-z]:\\[^\s'"`)\]]+/g,
  /(?<![\w.:/])\/(?:[\w.@+~-]+\/)+[\w.@+~-]*/g,
];

/**
 * Replace key-like tokens with `<redacted>` and absolute paths with `<path>`,
 * then cut to the stored length on code-point boundaries.
 */
export function redactErrorText(message: string, max = EVAL_ERROR_TEXT_MAX): string {
  let out = message;
  for (const re of SECRET_PATTERNS) out = out.replace(re, '<redacted>');
  for (const re of PATH_PATTERNS) out = out.replace(re, '<path>');
  return cutCodePoints(out.trim(), max);
}
