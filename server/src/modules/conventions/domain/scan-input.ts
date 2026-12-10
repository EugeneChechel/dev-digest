/**
 * Pure planning of the scan input: which config files to read, how the file
 * text is cut and budgeted, which stored rules go back to the model. No I/O.
 */
import { cutCodePoints } from '../../_shared/text.js';
import {
  KNOWN_RULES_CHARS,
  KNOWN_RULES_MAX,
  MAX_CONFIG_BYTES,
  MAX_CONFIG_FILES,
  MAX_SAMPLE_FILES,
  SCAN_FILE_CHARS,
  SCAN_TOTAL_CHARS,
} from '../constants.js';
import { classifyConventionPath } from '../helpers.js';

export interface ScanFile {
  path: string;
  text: string;
}

const TSCONFIG_RE = /(?:^|\/)tsconfig(?:\.[^/]*)?\.json$/;

function depth(path: string): number {
  return path.split('/').length - 1;
}

/**
 * Pick the config files to read: lint configs first, then `tsconfig` files by
 * depth and path; deduplicated, oversized files and files past the count cap
 * go to `skipped`.
 */
export function planConfigFiles(listed: readonly { path: string; bytes: number }[]): {
  toRead: string[];
  skipped: string[];
} {
  const seen = new Set<string>();
  const lint: string[] = [];
  const ts: string[] = [];
  const bytes = new Map<string, number>();
  for (const f of listed) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    bytes.set(f.path, f.bytes);
    if (classifyConventionPath(f.path) === 'lint_config') lint.push(f.path);
    else if (TSCONFIG_RE.test(f.path) && depth(f.path) <= 2) ts.push(f.path);
  }
  lint.sort((a, b) => a.localeCompare(b));
  ts.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  const toRead: string[] = [];
  const skipped: string[] = [];
  for (const path of [...lint, ...ts]) {
    if ((bytes.get(path) ?? 0) > MAX_CONFIG_BYTES || toRead.length >= MAX_CONFIG_FILES) skipped.push(path);
    else toRead.push(path);
  }
  return { toRead, skipped };
}

/**
 * Configs first, then samples in rank order, without duplicates. Each file is
 * cut to SCAN_FILE_CHARS; a file that does not fit SCAN_TOTAL_CHARS, or whose
 * text could not be read (absent from `texts`), is skipped and counted.
 */
export function buildScanInput(
  configs: readonly string[],
  samples: readonly string[],
  texts: ReadonlyMap<string, string>,
): { files: ScanFile[]; skippedFiles: number } {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const p of [...configs, ...samples.slice(0, MAX_SAMPLE_FILES)]) {
    if (seen.has(p)) continue;
    seen.add(p);
    ordered.push(p);
  }
  const files: ScanFile[] = [];
  let total = 0;
  let skippedFiles = 0;
  for (const path of ordered) {
    const raw = texts.get(path);
    if (raw === undefined) {
      skippedFiles++;
      continue;
    }
    const text = cutCodePoints(raw, SCAN_FILE_CHARS);
    if (total + text.length > SCAN_TOTAL_CHARS) {
      skippedFiles++;
      continue;
    }
    total += text.length;
    files.push({ path, text });
  }
  return { files, skippedFiles };
}

/** Stored rules to send back to the model: highest confidence first, at most KNOWN_RULES_MAX and KNOWN_RULES_CHARS. */
export function pickKnownRules(records: readonly { rule: string; confidence: number | null }[]): string[] {
  const sorted = [...records].sort(
    (a, b) => (b.confidence ?? -1) - (a.confidence ?? -1) || a.rule.localeCompare(b.rule),
  );
  const out: string[] = [];
  let chars = 0;
  for (const r of sorted) {
    if (out.length >= KNOWN_RULES_MAX || chars + r.rule.length > KNOWN_RULES_CHARS) break;
    out.push(r.rule);
    chars += r.rule.length;
  }
  return out;
}
