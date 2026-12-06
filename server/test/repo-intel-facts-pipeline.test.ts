/**
 * T2 — recordRepoFacts / incremental branches (SPEC-15 AC-5, AC-8, AC-9, AC-10, AC-12).
 * Real tmpdir clone, injected `io` spy (no ESM mocking), in-memory repository stub.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  buildRepoFacts,
  defaultFactsIo,
  recordRepoFacts,
  type FactsIo,
} from '../src/modules/repo-intel/pipeline/repo-facts.js';
import { walkClone } from '../src/modules/repo-intel/pipeline/walk.js';
import { runIncremental } from '../src/modules/repo-intel/pipeline/incremental.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
import type { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import type { IndexState, RepoFacts } from '../src/modules/repo-intel/types.js';
import type { Container } from '../src/platform/container.js';

function spyIo(): { io: FactsIo; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    io: {
      realpath: defaultFactsIo.realpath,
      readFile: async (root, rel) => {
        reads.push(rel);
        return defaultFactsIo.readFile(root, rel);
      },
    },
  };
}

describe('recordRepoFacts', () => {
  let root: string;
  let outside: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'facts-pipe-'));
    outside = await mkdtemp(join(tmpdir(), 'facts-out-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it('never reads .env, keeps only key names from .env.example (AC-4, AC-5)', async () => {
    await writeFile(join(root, '.env'), 'SECRET_TOKEN=abc');
    await writeFile(join(root, '.env.example'), 'PUBLIC_KEY=\n');
    await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }));
    const walk = await walkClone(root);
    const { io, reads } = spyIo();
    const facts = await buildRepoFacts(root, walk, io);
    expect(reads).not.toContain('.env');
    expect(facts.envKeys).toEqual(['PUBLIC_KEY']);
    expect(JSON.stringify(facts)).not.toContain('abc');
    expect(facts.scripts).toEqual([{ name: 'dev', command: 'vite' }]);
  });

  it('realpath guard: names in rootFiles that are symlinks to .env or outside the root are not read', async () => {
    await writeFile(join(root, '.env'), 'SECRET=1');
    await symlink(join(root, '.env'), join(root, '.env.example'));
    await writeFile(join(outside, 'secret.md'), 'outside text');
    await symlink(join(outside, 'secret.md'), join(root, 'README.md'));
    const { io, reads } = spyIo();
    const facts = await buildRepoFacts(
      root,
      { files: [], stats: { totalCandidates: 0, skippedTooLarge: 0, bounded: 0 }, extCounts: {}, rootFiles: ['.env.example', 'README.md'] },
      io,
    );
    expect(reads).toEqual([]);
    expect(facts.envKeys).toEqual([]);
    expect(facts.readmeExcerpt).toBeNull();
  });

  it('empty root gives empty facts (AC-9) and a store failure never throws (AC-10)', async () => {
    const walk = await walkClone(root);
    const facts = await buildRepoFacts(root, walk);
    expect(facts.packageManager).toBe('none');
    expect(facts.scripts).toEqual([]);
    await expect(
      recordRepoFacts(
        { replaceRepoFacts: async () => { throw new Error('db down'); }, getRepoFacts: async () => null },
        'r1',
        root,
        walk,
      ),
    ).resolves.toBeUndefined();
  });
});

describe('runIncremental — facts writes', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'facts-inc-'));
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src/a.ts'), 'export function a() { return 1; }\n');
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function makeRepo(existing: RepoFacts | null) {
    let facts = existing;
    const writes: RepoFacts[] = [];
    const state: IndexState = {
      repoId: 'r1', status: 'full', filesIndexed: 1, filesSkipped: 0, durationMs: 1,
      lastIndexedSha: 'sha-same', indexerVersion: INDEXER_VERSION, updatedAt: new Date(0),
    };
    const repo = {
      getRepoBasics: async () => ({ id: 'r1', owner: 'acme', name: 'app', clonePath: root, defaultBranch: 'main' }),
      tryGetIndexState: async () => state,
      touchIndexState: async () => {},
      getRepoFacts: async () => facts,
      replaceRepoFacts: async (_id: string, f: RepoFacts) => { facts = f; writes.push(f); },
    } as unknown as RepoIntelRepository;
    return { repo, writes };
  }
  const container = {
    db: {},
    git: { currentHead: async () => 'sha-same', diffNameOnly: async () => [], sync: async () => {} },
  } as unknown as Container;

  it('sha_unchanged: writes when facts are missing; refresh with facts does not; Resync always rewrites (AC-12)', async () => {
    await writeFile(join(root, 'package-lock.json'), '{}');
    const missing = makeRepo(null);
    await runIncremental(container, missing.repo, { repoId: 'r1' });
    expect(missing.writes).toHaveLength(1);
    expect(missing.writes[0]!.packageManager).toBe('npm');

    const present = makeRepo(missing.writes[0]!);
    await runIncremental(container, present.repo, { repoId: 'r1' });
    expect(present.writes).toHaveLength(0);

    await writeFile(join(root, 'yarn.lock'), '');
    await rm(join(root, 'package-lock.json'));
    await runIncremental(container, present.repo, { repoId: 'r1' }, { healIncomplete: true });
    expect(present.writes).toHaveLength(1);
    expect(present.writes[0]!.packageManager).toBe('yarn');
  });
});
