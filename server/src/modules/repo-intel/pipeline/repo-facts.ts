/**
 * repo-intel pipeline — record repo-level facts (onboarding tour input).
 *
 * Runs after each index pass and persists one `repo_facts` row. Safety rules
 * (the clone is untrusted input):
 *   - only names from the `ROOT_FACT_FILES` allowlist, and only when the name
 *     is in `walk.rootFiles` (regular files in the clone root; symlinks were
 *     never listed);
 *   - a candidate whose real path has the basename `.env`, or that resolves
 *     outside the clone, is skipped before any read;
 *   - the lockfile is detected by name only (it can be larger than the read cap);
 *   - `.env` itself is never read, and only variable NAMES leave `.env.example`.
 *
 * Nothing here may fail an index run: every entry point swallows errors (the
 * index status is unaffected, S15 AC-10).
 */
import { realpath } from 'node:fs/promises';
import { basename, join, sep } from 'node:path';
import { readContainedFile } from '../../../platform/contained-read.js';
import { ENV_FILE_BASENAME, ROOT_FACT_FILES } from '../constants.js';
import {
  detectPackageManager,
  emptyRepoFacts,
  parseComposeServices,
  parseEnvKeys,
  parseMakeTargets,
  parseRootScripts,
  readmeExcerpt,
  tallyLanguages,
} from '../domain/repo-facts.js';
import type { RepoIntelRepository } from '../repository.js';
import type { RepoFacts } from '../types.js';
import { walkClone, type WalkResult } from './walk.js';

/** File-system seam, injectable so tests can count reads without mocking ESM. */
export interface FactsIo {
  readFile: (cloneRoot: string, rel: string) => Promise<string | null>;
  realpath: (path: string) => Promise<string>;
}

export const defaultFactsIo: FactsIo = {
  readFile: (cloneRoot, rel) => readContainedFile(cloneRoot, rel),
  realpath,
};

type FactsStore = Pick<RepoIntelRepository, 'replaceRepoFacts' | 'getRepoFacts'>;
type WalkFacts = Pick<WalkResult, 'files' | 'stats' | 'extCounts' | 'rootFiles'>;

/** Read an allowlisted root file, or null when it is unsafe or unreadable. */
async function readRootFile(
  io: FactsIo,
  clonePath: string,
  name: string,
): Promise<string | null> {
  try {
    const realRoot = await io.realpath(clonePath);
    const real = await io.realpath(join(clonePath, name));
    if (basename(real) === ENV_FILE_BASENAME) return null;
    if (!real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) return null;
    return await io.readFile(clonePath, name);
  } catch {
    return null;
  }
}

/** First allowlisted candidate present in the root listing, with its content. */
async function readFirst(
  io: FactsIo,
  clonePath: string,
  rootFiles: ReadonlySet<string>,
  candidates: readonly string[],
): Promise<{ name: string; content: string | null } | null> {
  const name = candidates.find((c) => rootFiles.has(c));
  if (!name) return null;
  return { name, content: await readRootFile(io, clonePath, name) };
}

/** Build the facts for one clone. Exported for tests; never throws on bad files. */
export async function buildRepoFacts(
  clonePath: string,
  walk: WalkFacts,
  io: FactsIo = defaultFactsIo,
): Promise<RepoFacts> {
  const rootFiles = new Set(walk.rootFiles);
  const facts = emptyRepoFacts();

  const pm = detectPackageManager(walk.rootFiles);
  facts.packageManager = pm.packageManager;
  facts.lockfile = pm.lockfile;

  const pkg = await readFirst(io, clonePath, rootFiles, ROOT_FACT_FILES.packageJson);
  facts.scripts = parseRootScripts(pkg?.content ?? null);

  const compose = await readFirst(io, clonePath, rootFiles, ROOT_FACT_FILES.compose);
  if (compose?.content != null) {
    facts.composeFile = compose.name;
    facts.composeServices = parseComposeServices(compose.content);
  }

  const env = await readFirst(io, clonePath, rootFiles, ROOT_FACT_FILES.envExample);
  facts.envKeys = parseEnvKeys(env?.content ?? null);
  facts.envFile = env?.content != null ? env.name : null;

  const make = await readFirst(io, clonePath, rootFiles, ROOT_FACT_FILES.makefile);
  facts.makeTargets = parseMakeTargets(make?.content ?? null);

  const readme = await readFirst(io, clonePath, rootFiles, ROOT_FACT_FILES.readme);
  facts.readmeExcerpt = readmeExcerpt(readme?.content ?? null);

  facts.languages = tallyLanguages(walk.extCounts);
  facts.sourceFiles = { indexed: walk.files.length, total: walk.stats.totalCandidates };
  return facts;
}

/** Record (replace) the repo's facts. Never throws. */
export async function recordRepoFacts(
  repository: FactsStore,
  repoId: string,
  clonePath: string,
  walk: WalkFacts,
  io: FactsIo = defaultFactsIo,
): Promise<void> {
  try {
    const facts = await buildRepoFacts(clonePath, walk, io);
    await repository.replaceRepoFacts(repoId, facts);
  } catch {
    // Facts are best-effort; the index result must not depend on them.
  }
}

/**
 * Walk the clone and record facts (used by incremental paths that have no walk
 * result yet). With `onlyIfMissing`, an existing row that already has `envFile` is left alone — a plain
 * refresh on an unchanged SHA writes nothing; Resync forces a rewrite.
 * Never throws.
 */
export async function recordFactsFromClone(
  repository: FactsStore,
  repoId: string,
  clonePath: string,
  opts: { onlyIfMissing?: boolean } = {},
): Promise<void> {
  try {
    if (opts.onlyIfMissing) {
      const existing = await repository.getRepoFacts(repoId);
      // Rows recorded before `envFile` existed lack the key: rebuild them once.
      if (existing !== null && existing.envFile !== undefined) return;
    }
    const walk = await walkClone(clonePath);
    await recordRepoFacts(repository, repoId, clonePath, walk);
  } catch {
    // see recordRepoFacts
  }
}
