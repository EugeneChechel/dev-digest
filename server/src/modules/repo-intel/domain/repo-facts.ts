/**
 * repo-intel domain — pure parsers for repo-level facts (onboarding tour).
 *
 * No I/O: callers hand in file text (already read safely) and get plain data
 * back. Everything is tolerant: malformed input yields empty results, never a
 * throw. Only NAMES are extracted from env/compose/make files, never values.
 */
import {
  LANGUAGE_BY_EXT,
  LOCKFILE_PACKAGE_MANAGER,
  MAX_FACT_ITEMS,
  MAX_FACT_SCRIPTS,
  README_EXCERPT_BYTES,
} from '../constants.js';
import type { RepoFacts, RepoPackageManager } from '../types.js';

/** Max chars kept of one `package.json` script command. */
const SCRIPT_COMMAND_MAX_CHARS = 300;

export function emptyRepoFacts(): RepoFacts {
  return {
    version: 1,
    packageManager: 'none',
    lockfile: null,
    scripts: [],
    composeFile: null,
    composeServices: [],
    envKeys: [],
    envFile: null,
    makeTargets: [],
    languages: [],
    readmeExcerpt: null,
    sourceFiles: { indexed: 0, total: 0 },
  };
}

/** Lockfile (by presence in the repo root) → package manager + its file name. */
export function detectPackageManager(rootFiles: readonly string[]): {
  packageManager: RepoPackageManager;
  lockfile: string | null;
} {
  const present = new Set(rootFiles);
  for (const [file, pm] of LOCKFILE_PACKAGE_MANAGER) {
    if (present.has(file)) return { packageManager: pm, lockfile: file };
  }
  return { packageManager: 'none', lockfile: null };
}

/** `scripts` of a root `package.json` (string commands only, capped). */
export function parseRootScripts(packageJson: string | null): { name: string; command: string }[] {
  if (!packageJson) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(packageJson);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) return [];
  const scripts = (parsed as { scripts?: unknown }).scripts;
  if (typeof scripts !== 'object' || scripts === null || Array.isArray(scripts)) return [];
  const out: { name: string; command: string }[] = [];
  for (const [name, command] of Object.entries(scripts as Record<string, unknown>)) {
    if (typeof command !== 'string') continue;
    out.push({ name, command: command.slice(0, SCRIPT_COMMAND_MAX_CHARS) });
    if (out.length >= MAX_FACT_SCRIPTS) break;
  }
  return out;
}

/** Service names under the top-level `services:` key of a compose file. */
export function parseComposeServices(compose: string | null): string[] {
  if (!compose) return [];
  const lines = compose.split(/\r?\n/);
  const start = lines.findIndex((l) => /^services:\s*(#.*)?$/.test(l));
  if (start === -1) return [];
  const out: string[] = [];
  let childIndent: number | null = null;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break; // next top-level key
    if (childIndent === null) childIndent = indent;
    if (indent !== childIndent) continue;
    const m = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:/.exec(line.trim());
    const name = m?.[1] ?? m?.[2] ?? m?.[3];
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= MAX_FACT_ITEMS) break;
  }
  return out;
}

/** Variable NAMES from a `.env.example`-style file. Values are discarded. */
export function parseEnvKeys(envExample: string | null): string[] {
  if (!envExample) return [];
  const out: string[] = [];
  for (const line of envExample.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m?.[1] && !out.includes(m[1])) out.push(m[1]);
    if (out.length >= MAX_FACT_ITEMS) break;
  }
  return out;
}

/** Target names of a Makefile (no dot-targets, pattern rules or variables). */
export function parseMakeTargets(makefile: string | null): string[] {
  if (!makefile) return [];
  const out: string[] = [];
  for (const line of makefile.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*:(?![=:])/.exec(line);
    if (m?.[1] && !out.includes(m[1])) out.push(m[1]);
    if (out.length >= MAX_FACT_ITEMS) break;
  }
  return out;
}

/** First README bytes (≤ README_EXCERPT_BYTES), never cutting a UTF-8 character. */
export function readmeExcerpt(content: string | null): string | null {
  if (content === null) return null;
  const buf = Buffer.from(content, 'utf8');
  if (buf.length <= README_EXCERPT_BYTES) return content;
  let end = README_EXCERPT_BYTES;
  // A continuation byte (10xxxxxx) at the cut means we'd split a character.
  while (end > 0 && ((buf[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end).toString('utf8');
}

/** Extension counts → languages sorted by files DESC, then name ASC. */
export function tallyLanguages(extCounts: Readonly<Record<string, number>>): {
  language: string;
  files: number;
}[] {
  const byLang = new Map<string, number>();
  for (const [ext, count] of Object.entries(extCounts)) {
    const language = LANGUAGE_BY_EXT[ext.toLowerCase()];
    if (!language) continue;
    byLang.set(language, (byLang.get(language) ?? 0) + count);
  }
  return [...byLang.entries()]
    .map(([language, files]) => ({ language, files }))
    .sort((a, b) => b.files - a.files || a.language.localeCompare(b.language));
}
