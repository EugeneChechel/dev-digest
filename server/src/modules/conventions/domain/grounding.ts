/**
 * Grounding: a model candidate is kept only when its evidence is a real run of
 * lines of a file that was sent to the model. Pure functions, no I/O.
 */
import type { ConventionDropReason } from '@devdigest/shared';
import {
  CATEGORY_MAX,
  DEFAULT_CATEGORY,
  MAX_KEPT,
  SNIPPET_MAX_CHARS,
  SNIPPET_MAX_LINES,
} from '../constants.js';
import { cutCodePoints } from '../../_shared/text.js';
import type { DropCounts, GroundedCandidate, KnownCandidate } from '../types.js';
import type { ConventionModelOutput } from './model-output.js';
import type { ScanFile } from './scan-input.js';

export function emptyDropCounts(): DropCounts {
  return {
    path_not_sampled: 0,
    snippet_not_found: 0,
    snippet_too_long: 0,
    invalid: 0,
    secret_like: 0,
    duplicate: 0,
    over_limit: 0,
  };
}

/** Repo-relative path: surrounding space, a leading `./` or `/` and a trailing `:N` / `:N-M` removed. */
export function normalisePath(raw: string): string {
  let p = raw.trim();
  while (p.startsWith('./')) p = p.slice(2);
  p = p.replace(/^\/+/, '');
  return p.replace(/:\d+(?:-\d+)?$/, '');
}

/** Rule for duplicate detection: lowercase, whitespace collapsed, trimmed, one trailing `.` removed. */
export function normaliseRule(rule: string): string {
  const t = rule.toLowerCase().replace(/\s+/g, ' ').trim();
  return t.endsWith('.') ? t.slice(0, -1) : t;
}

/** Category: lowercase, trimmed, at most CATEGORY_MAX characters; `general` when empty. */
export function normaliseCategory(raw: string): string {
  const c = cutCodePoints(raw.trim().toLowerCase(), CATEGORY_MAX).trim();
  return c || DEFAULT_CATEGORY;
}

/** File text → lines (CRLF or LF, so line numbers match). */
function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

const rtrim = (s: string): string => s.replace(/\s+$/, '');

/** Remove the whitespace prefix shared by all non-empty lines. */
function dedent(lines: readonly string[]): string[] {
  let common: string | null = null;
  for (const l of lines) {
    if (l === '') continue;
    const indent = /^[ \t]*/.exec(l)![0];
    if (common === null) common = indent;
    else {
      let i = 0;
      while (i < common.length && i < indent.length && common[i] === indent[i]) i++;
      common = common.slice(0, i);
    }
  }
  const n = common?.length ?? 0;
  return lines.map((l) => (l === '' ? l : l.slice(n)));
}

/** Snippet lines after trailing whitespace and edge blank lines are removed. */
function snippetLines(snippet: string): string[] {
  const lines = splitLines(snippet).map(rtrim);
  let a = 0;
  let b = lines.length;
  while (a < b && lines[a] === '') a++;
  while (b > a && lines[b - 1] === '') b--;
  return lines.slice(a, b);
}

/**
 * First place where the snippet is a contiguous run of lines of the file
 * (trailing whitespace ignored, common indentation removed on both sides).
 * `start`/`end` are 1-based; `text` is the exact file text of those lines.
 */
export function matchSnippet(
  fileText: string,
  snippet: string,
): { start: number; end: number; text: string } | null {
  const want = snippetLines(snippet);
  if (want.length === 0) return null;
  const wantNorm = dedent(want);
  const original = splitLines(fileText);
  const trimmed = original.map(rtrim);
  for (let i = 0; i + want.length <= trimmed.length; i++) {
    const window = dedent(trimmed.slice(i, i + want.length));
    if (window.every((l, k) => l === wantNorm[k])) {
      return {
        start: i + 1,
        end: i + want.length,
        text: original.slice(i, i + want.length).join('\n'),
      };
    }
  }
  return null;
}

const TOKEN_RE = /(?<![A-Za-z0-9])(?:sk-|ghp_|gho_|github_pat_|xox|AKIA)[A-Za-z0-9_-]{16,}/;
/**
 * Credential assignment: key containing password / secret / token / api_key (also `apiKey`, `api-key`),
 * optional closing quote or `]` (`headers["token"]`), then either `:` directly or a type annotation
 * followed by `=` / `:=`, then a quoted literal of 8+ characters. A type annotation is a name plus
 * bracketed arguments; a comma or space is allowed only inside `<…>` / `[…]`, so `{ token: tok, a: "…" }`
 * and `f(token: string, mode = '…')` are not credentials. Every quantifier is bounded or disjoint
 * (no catastrophic backtracking).
 */
const TYPE_NAME = String.raw`&?[A-Za-z_][\w.]*(?:<[\w.,|\[\] ]{0,60}>|\[[\w.,| ]{0,60}\])*`;
/** One type or a union of up to five (`string | null`). */
const TYPE_ANNOTATION = String.raw`${TYPE_NAME}(?:\s*\|\s*${TYPE_NAME}){0,4}`;
const ASSIGNMENT_RE = new RegExp(
  String.raw`(?:password|passwd|secret|token|api[_-]?key)[\w.-]*["'\]]*` +
    String.raw`(?:\??\s*:\s*${TYPE_ANNOTATION}\s*(?::=|=)|\s*(?::=|=|:))` +
    String.raw`\s*(["'\x60])(?:(?!\1).){8,}\1`,
  'i',
);

/** A line that looks like a private key, a provider token or a credential assignment. */
export function isSecretLike(line: string): boolean {
  if (line.includes('-----BEGIN') && line.includes('PRIVATE KEY')) return true;
  return TOKEN_RE.test(line) || ASSIGNMENT_RE.test(line);
}

/**
 * Ground the model output against the files sent. Order of checks per candidate:
 * invalid / snippet_too_long → path_not_sampled → snippet_not_found → secret_like → duplicate;
 * then only the top MAX_KEPT by confidence are kept (the rest `over_limit`).
 */
export function groundCandidates(
  output: ConventionModelOutput,
  files: readonly ScanFile[],
  known: readonly KnownCandidate[],
): { kept: GroundedCandidate[]; dropped: DropCounts; proposed: number } {
  const dropped = emptyDropCounts();
  const drop = (r: ConventionDropReason): void => {
    dropped[r]++;
  };
  const byPath = new Map(files.map((f) => [f.path, f.text]));
  const seenRules = new Set(known.map((k) => normaliseRule(k.rule)));
  const seenSpans = new Set(
    known
      .filter((k) => k.evidencePath && k.evidenceStartLine != null && k.evidenceEndLine != null)
      .map((k) => `${k.evidencePath}:${k.evidenceStartLine}-${k.evidenceEndLine}`),
  );
  const survivors: GroundedCandidate[] = [];

  for (const c of output.candidates) {
    const rule = c.rule.trim();
    const want = snippetLines(c.evidence_snippet);
    if (!rule || want.length === 0) {
      drop('invalid');
      continue;
    }
    if (want.length > SNIPPET_MAX_LINES || want.join('\n').length > SNIPPET_MAX_CHARS) {
      drop('snippet_too_long');
      continue;
    }
    const path = normalisePath(c.evidence_path);
    const text = byPath.get(path);
    if (text === undefined) {
      drop('path_not_sampled');
      continue;
    }
    const m = matchSnippet(text, c.evidence_snippet);
    if (!m) {
      drop('snippet_not_found');
      continue;
    }
    if (m.text.split('\n').some(isSecretLike)) {
      drop('secret_like');
      continue;
    }
    const ruleKey = normaliseRule(rule);
    const spanKey = `${path}:${m.start}-${m.end}`;
    if (seenRules.has(ruleKey) || seenSpans.has(spanKey)) {
      drop('duplicate');
      continue;
    }
    seenRules.add(ruleKey);
    seenSpans.add(spanKey);
    survivors.push({
      rule,
      category: normaliseCategory(c.category),
      evidencePath: path,
      evidenceStartLine: m.start,
      evidenceEndLine: m.end,
      evidenceSnippet: m.text,
      confidence: c.confidence,
    });
  }

  // Array.prototype.sort is stable, so equal confidences keep the model's order.
  const ranked = [...survivors].sort((a, b) => b.confidence - a.confidence);
  const kept = ranked.slice(0, MAX_KEPT);
  dropped.over_limit += ranked.length - kept.length;
  return { kept, dropped, proposed: output.candidates.length };
}
