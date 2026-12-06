/**
 * CR-3 — the env template that exists in the repo is the one the run step names:
 * `.env.sample` → `cp .env.sample .env`, source `.env.sample`; facts recorded before
 * the field existed fall back to `.env.example` (SPEC-15 AC-2, AC-4, AC-39).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRepoFacts, defaultFactsIo } from '../src/modules/repo-intel/pipeline/repo-facts.js';
import { walkClone } from '../src/modules/repo-intel/pipeline/walk.js';
import { buildRunSteps } from '../src/modules/onboarding/domain/sections.js';
import type { RepoFactsView } from '../src/modules/onboarding/types.js';

const facts = (over: Partial<RepoFactsView> = {}): RepoFactsView => ({
  packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [], composeFile: null, composeServices: [],
  envKeys: ['API_KEY', 'DB_URL'], makeTargets: [], languages: [], readmeExcerpt: null,
  sourceFiles: { indexed: 1, total: 1 }, ...over,
});

const envStep = (f: RepoFactsView) => buildRunSteps(f).find((s) => s.step === 'environment');

describe('run step "environment"', () => {
  it('names .env.sample as command and source when that is the template', () => {
    expect(envStep(facts({ envFile: '.env.sample' }))).toEqual({
      step: 'environment',
      command: 'cp .env.sample .env  # API_KEY DB_URL',
      source: '.env.sample',
    });
  });

  it('facts recorded without the field still name .env.example', () => {
    expect(envStep(facts())).toMatchObject({ command: 'cp .env.example .env  # API_KEY DB_URL', source: '.env.example' });
  });
});

describe('buildRepoFacts records which env template it read', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'envfile-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('.env.sample → envFile .env.sample; no template → null', async () => {
    await writeFile(join(root, '.env.sample'), 'TOKEN=\n');
    expect((await buildRepoFacts(root, await walkClone(root), defaultFactsIo)).envFile).toBe('.env.sample');
    await rm(join(root, '.env.sample'));
    const none = await buildRepoFacts(root, await walkClone(root), defaultFactsIo);
    expect(none.envFile).toBeNull();
    expect(none.envKeys).toEqual([]);
  });
});
