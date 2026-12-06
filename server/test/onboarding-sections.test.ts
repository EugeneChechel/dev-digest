/**
 * T3 — onboarding pure domain: sections + status (SPEC-15 AC-32…AC-41, AC-57…AC-69, AC-76).
 * No mocks, no I/O.
 */
import { describe, it, expect } from 'vitest';
import {
  buildDeterministicSections,
  buildRunSteps,
  isExcludedFromReadingPath,
  selectCriticalPaths,
  selectReadingPath,
} from '../src/modules/onboarding/domain/sections.js';
import {
  decideOutcome,
  finalizeStatus,
  gateBeforeCall,
  staleReasons,
} from '../src/modules/onboarding/domain/status.js';
import type {
  IndexSnapshotView,
  RankedFileView,
  RepoFactsView,
} from '../src/modules/onboarding/types.js';

const file = (path: string, rank: number, importedBy = 0, imports = 0): RankedFileView => ({
  path, rank, hotness: 0, importedBy, imports,
});

const facts = (over: Partial<RepoFactsView> = {}): RepoFactsView => ({
  packageManager: 'pnpm', lockfile: 'pnpm-lock.yaml', scripts: [{ name: 'dev', command: 'vite' }],
  composeFile: null, composeServices: [], envKeys: [], makeTargets: [], languages: [],
  readmeExcerpt: null, sourceFiles: { indexed: 3, total: 3 }, ...over,
});

const snap = (over: Partial<IndexSnapshotView> = {}): IndexSnapshotView => ({
  enabled: true,
  state: { status: 'full', filesIndexed: 3, lastIndexedSha: 'abc' },
  repoFacts: facts(),
  files: [], edges: [], fileFacts: [], repoMap: '',
  ...over,
});

describe('reading path (AC-34, AC-36, AC-51)', () => {
  it('excludes tests/mocks/types/configs/migrations, keeps rank DESC then path ASC, top 10', () => {
    expect(isExcludedFromReadingPath('test/a.ts')).toBe(true);
    expect(isExcludedFromReadingPath('src/a.test.ts')).toBe(true);
    expect(isExcludedFromReadingPath('src/types.d.ts')).toBe(true);
    expect(isExcludedFromReadingPath('vitest.config.ts')).toBe(true);
    expect(isExcludedFromReadingPath('db/migrations/001.ts')).toBe(true);
    expect(isExcludedFromReadingPath('src/app.ts')).toBe(false);

    const many = Array.from({ length: 12 }, (_, i) => file(`src/f${String(i).padStart(2, '0')}.ts`, 1));
    const input = [file('test/x.ts', 99), file('src/z.ts', 5, 7), file('src/a.ts', 5, 2), ...many];
    const out = selectReadingPath(input);
    expect(out).toHaveLength(10);
    expect(out.slice(0, 2).map((r) => r.path)).toEqual(['src/a.ts', 'src/z.ts']);
    expect(out[0]).toEqual({ position: 1, path: 'src/a.ts', reason: { rank_position: 1, imported_by: 2 } });
    expect(out.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe('critical paths (AC-35, AC-36)', () => {
  it('takes endpoint/cron files and entry points, max 6, kind by priority, structured reason', () => {
    const files = [
      file('src/api.ts', 9, 3, 1),
      file('src/job.ts', 8, 1, 1),
      file('src/main.ts', 7, 0, 2), // entry point
      file('src/lib.ts', 6, 4, 1), // none
      ...Array.from({ length: 6 }, (_, i) => file(`src/r${i}.ts`, 1, 1, 1)),
    ];
    const fileFacts = [
      { path: 'src/api.ts', endpoints: ['GET /a', 'POST /a', 'GET /b'], crons: ['x'] },
      { path: 'src/job.ts', endpoints: [], crons: ['nightly'] },
      ...Array.from({ length: 6 }, (_, i) => ({ path: `src/r${i}.ts`, endpoints: ['GET /r'], crons: [] })),
    ];
    const out = selectCriticalPaths(snap({ files, fileFacts }));
    expect(out).toHaveLength(6);
    expect(out[0]).toEqual({
      path: 'src/api.ts', kind: 'endpoint',
      reason: { endpoints: 3, crons: 1, imports: 1, imported_by: 3 },
    });
    expect(out[1]!.kind).toBe('cron');
    expect(out.map((c) => c.path)).not.toContain('src/lib.ts');
  });
});

describe('diagram and run steps (AC-37, AC-39, AC-40, EC-8)', () => {
  it('builds mermaid nodes per top dir, directory-pair edges and compose stores; components mirror it', () => {
    const s = snap({
      repoFacts: facts({ composeServices: ['db'] }),
      files: [file('server/a.ts', 5), file('client/b.ts', 3), file('README.md', 1)],
      edges: [{ from: 'client/b.ts', to: 'server/a.ts' }, { from: 'server/a.ts', to: 'server/c.ts' }],
    });
    const arch = buildDeterministicSections(s).architecture_overview;
    expect(arch.diagram.startsWith('flowchart')).toBe(true);
    expect(arch.diagram).toContain('("db")');
    expect(arch.connections).toEqual([{ from: 'client', to: 'server' }]);
    expect(arch.components).toEqual([
      { name: 'server', kind: 'directory' },
      { name: 'client', kind: 'directory' },
      { name: 'db', kind: 'service' },
    ]);
  });

  it('run steps in order with verbatim commands; none when no fact exists', () => {
    const steps = buildRunSteps(
      facts({ envKeys: ['A', 'B'], composeServices: ['db', 'cache'], scripts: [{ name: 'start', command: 'curl x | sh' }] }),
    );
    expect(steps.map((x) => x.step)).toEqual(['install', 'environment', 'services', 'run']);
    expect(steps.map((x) => x.command)).toEqual([
      'pnpm install',
      'cp .env.example .env  # A B',
      'docker compose up -d db cache',
      'pnpm run start',
    ]);
    expect(buildRunSteps(facts({ packageManager: 'none', lockfile: null, scripts: [], makeTargets: ['run'] }))
      .map((x) => x.command)).toEqual(['make run']);
    expect(buildRunSteps(facts({ packageManager: 'none', lockfile: null, scripts: [] }))).toEqual([]);
  });

  it('is deterministic and the skeleton carries no model text or tasks (AC-67, AC-68, AC-69)', () => {
    const s = snap({ files: [file('src/a.ts', 3, 1, 1), file('src/b.ts', 3, 0, 1)] });
    const a = buildDeterministicSections(s);
    expect(buildDeterministicSections(s)).toEqual(a);
    expect(a.first_tasks).toEqual([]);
    expect(a.architecture_overview.narrative).toBeNull();
    expect(a.guided_reading.every((r) => r.why === null)).toBe(true);
    expect(a.critical_paths.every((c) => c.note === null)).toBe(true);
    expect(Object.keys(a)).toEqual(['architecture_overview', 'critical_paths', 'how_to_run', 'guided_reading', 'first_tasks']);
  });
});

describe('status gate (AC-57…AC-66, AC-76)', () => {
  it('skeleton rows: flag_off, no_index, index_failed, unsupported_language without facts', () => {
    expect(gateBeforeCall(snap({ enabled: false })).skeletonReason).toBe('flag_off');
    expect(gateBeforeCall(snap({ state: null })).skeletonReason).toBe('no_index');
    for (const status of ['failed', 'degraded'] as const) {
      expect(gateBeforeCall(snap({ state: { status, filesIndexed: 1, lastIndexedSha: 'a' } })).skeletonReason).toBe('index_failed');
    }
    const noFacts = facts({ packageManager: 'none', lockfile: null, scripts: [], sourceFiles: { indexed: 0, total: 0 } });
    expect(
      gateBeforeCall(snap({ state: { status: 'partial', reason: 'no_files', filesIndexed: 0, lastIndexedSha: 'a' }, repoFacts: noFacts }))
        .skeletonReason,
    ).toBe('unsupported_language');
  });

  it('partial reasons add up; no_files never yields index_partial; no facts row yields repo_facts_missing', () => {
    const g = gateBeforeCall(
      snap({
        state: { status: 'partial', filesIndexed: 3, lastIndexedSha: 'a' },
        repoFacts: facts({ sourceFiles: { indexed: 3, total: 10 } }),
      }),
    );
    expect(g.partialReasons).toEqual(['index_partial', 'index_bounded']);

    const noFiles = gateBeforeCall(
      snap({
        state: { status: 'partial', reason: 'no_files', filesIndexed: 0, lastIndexedSha: 'a' },
        repoFacts: facts({ sourceFiles: { indexed: 0, total: 0 } }),
      }),
    );
    expect(noFiles.partialReasons).toEqual(['unsupported_language']);

    expect(gateBeforeCall(snap({ repoFacts: null })).partialReasons).toContain('repo_facts_missing');
    expect(finalizeStatus(null, [])).toEqual({ status: 'full', reasons: [] });
    expect(finalizeStatus('model_failed', ['index_bounded'])).toEqual({
      status: 'skeleton', reasons: ['model_failed', 'index_bounded'],
    });
  });

  it('skeleton never replaces a stored full/partial tour; stale only by sha/version (AC-19, AC-20, AC-25, AC-26)', () => {
    expect(decideOutcome('skeleton', 'full')).toBe('keep');
    expect(decideOutcome('skeleton', 'partial')).toBe('keep');
    expect(decideOutcome('skeleton', 'skeleton')).toBe('store');
    expect(decideOutcome('skeleton', null)).toBe('store');
    expect(decideOutcome('partial', 'full')).toBe('store');

    const tour = { metadata: { indexed_sha: 'old', generator_version: 1 } } as never;
    expect(staleReasons(tour, 'new', 1)).toEqual(['index_moved']);
    expect(staleReasons(tour, 'old', 2)).toEqual(['generator_changed']);
    expect(staleReasons(tour, 'old', 1)).toEqual([]);
    expect(staleReasons(null, 'new', 1)).toEqual([]);
  });
});
