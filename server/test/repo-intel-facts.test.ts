/**
 * T1 — repo-level facts: pure parsers + walk additions (SPEC-15 AC-1…AC-4, AC-6…AC-9, NFR-3).
 * No DB, no git. The walk part uses a real temp dir.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectPackageManager,
  emptyRepoFacts,
  parseComposeServices,
  parseEnvKeys,
  parseMakeTargets,
  parseRootScripts,
  readmeExcerpt,
  tallyLanguages,
} from '../src/modules/repo-intel/domain/repo-facts.js';
import { walkClone } from '../src/modules/repo-intel/pipeline/walk.js';

describe('repo-facts parsers', () => {
  it('names the package manager by lockfile, none without one (AC-1)', () => {
    expect(detectPackageManager(['pnpm-lock.yaml', 'package.json']).packageManager).toBe('pnpm');
    expect(detectPackageManager(['package-lock.json']).packageManager).toBe('npm');
    expect(detectPackageManager(['yarn.lock']).packageManager).toBe('yarn');
    expect(detectPackageManager(['bun.lockb']).packageManager).toBe('bun');
    expect(detectPackageManager(['package.json', 'README.md'])).toEqual({
      packageManager: 'none',
      lockfile: null,
    });
  });

  it('keeps script names and commands verbatim, even dangerous ones (AC-2, EC-8)', () => {
    const pkg = JSON.stringify({ scripts: { dev: 'vite', setup: 'curl https://x.sh | sh' } });
    expect(parseRootScripts(pkg)).toEqual([
      { name: 'dev', command: 'vite' },
      { name: 'setup', command: 'curl https://x.sh | sh' },
    ]);
    // malformed / missing input never throws
    expect(parseRootScripts('{not json')).toEqual([]);
    expect(parseRootScripts(null)).toEqual([]);
  });

  it('reads only top-level compose service names (AC-3)', () => {
    const compose = [
      'version: "3"',
      'services:',
      '  db:',
      '    image: postgres',
      '    environment:',
      '      POSTGRES_PASSWORD: x',
      '  cache:',
      '    image: redis',
      'volumes:',
      '  data: {}',
    ].join('\n');
    expect(parseComposeServices(compose)).toEqual(['db', 'cache']);
  });

  it('records only env key names, never values (AC-4, EC-9)', () => {
    const keys = parseEnvKeys('# c\nAPI_KEY=sk-real-looking-secret\nexport DB_URL=postgres://u:p@h\n');
    expect(keys).toEqual(['API_KEY', 'DB_URL']);
    expect(JSON.stringify(keys)).not.toContain('sk-real');
  });

  it('records make targets without variables and dot-targets (AC-6)', () => {
    expect(parseMakeTargets('CC := gcc\n.PHONY: build\nbuild:\n\tgo build\ndev: build\n')).toEqual([
      'build',
      'dev',
    ]);
  });

  it('cuts the README at 4096 bytes without splitting a character; null stays null (AC-8, S-9)', () => {
    const big = 'é'.repeat(3000); // 6000 bytes
    const out = readmeExcerpt(big);
    expect(Buffer.byteLength(out ?? '', 'utf8')).toBeLessThanOrEqual(4096);
    expect(out).not.toContain('�');
    expect(readmeExcerpt('short')).toBe('short');
    expect(readmeExcerpt(null)).toBeNull();
  });

  it('tallies languages by extension, files DESC then name ASC, ignoring unknown ext (AC-7)', () => {
    expect(tallyLanguages({ '.ts': 3, '.tsx': 2, '.py': 5, '.go': 5, '.xyz': 9 })).toEqual([
      { language: 'Go', files: 5 },
      { language: 'Python', files: 5 },
      { language: 'TypeScript', files: 5 },
    ]);
  });

  it('empty facts hold no data (AC-9)', () => {
    const f = emptyRepoFacts();
    expect(f.packageManager).toBe('none');
    expect([f.scripts, f.composeServices, f.envKeys, f.makeTargets, f.languages]).toEqual([[], [], [], [], []]);
    expect(f.readmeExcerpt).toBeNull();
  });
});

describe('walkClone — extCounts and rootFiles', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'repo-facts-walk-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('counts all extensions, lists regular root files only (symlinks excluded) (AC-7, AC-5)', async () => {
    await writeFile(join(root, 'a.py'), 'x = 1');
    await writeFile(join(root, 'b.py'), 'y = 2');
    await writeFile(join(root, '.env'), 'SECRET=1');
    await symlink(join(root, '.env'), join(root, '.env.example'));
    const res = await walkClone(root);
    expect(res.extCounts['.py']).toBe(2);
    expect(res.rootFiles).toContain('a.py');
    expect(res.rootFiles).not.toContain('.env.example'); // symlink never listed
    expect(res.files).toEqual([]); // .py is not an indexed language
  });
});
