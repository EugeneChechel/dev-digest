/**
 * T9 — `Onboarding` contract (SPEC-15 AC-13, AC-38, AC-41, AC-71, NFR-6).
 * Kept next to contracts.test.ts, which stays untouched.
 */
import { describe, it, expect } from 'vitest';
import { Onboarding, OnboardingResponse } from '@devdigest/shared';

const metadata = {
  status: 'partial', reasons: ['index_bounded'], generated_at: '2026-12-05T10:00:00.000Z', indexed_sha: 'abc1234',
  generator_version: 1, files_indexed: 5, files_total: 9, rank_signal: 'import_graph', truncated: false,
  provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', llm_calls: 1, tokens_in: 10, tokens_out: 5, cost_usd: null,
};

const tour = {
  architecture_overview: {
    narrative: null,
    facts: { languages: [{ language: 'TypeScript', files: 5 }], package_manager: 'pnpm', top_level_dirs: ['src'], entry_points: [] },
    diagram: 'flowchart LR\n  d0["src"]',
    components: [{ name: 'src', kind: 'directory' }],
    connections: [],
  },
  critical_paths: [{ path: 'src/a.ts', kind: 'endpoint', reason: { endpoints: 1, crons: 0, imports: 0, imported_by: 2 }, note: null }],
  how_to_run: [{ step: 'install', command: 'pnpm install', source: 'pnpm-lock.yaml' }],
  guided_reading: [{ position: 1, path: 'src/a.ts', reason: { rank_position: 1, imported_by: 2 }, why: null }],
  first_tasks: [],
  metadata,
};

describe('Onboarding contract', () => {
  it('parses the new shape with the five sections in fixed key order and full metadata', () => {
    const parsed = Onboarding.parse(tour);
    expect(Object.keys(parsed)).toEqual([
      'architecture_overview', 'critical_paths', 'how_to_run', 'guided_reading', 'first_tasks', 'metadata',
    ]);
    expect(Object.keys(parsed.metadata)).toEqual(expect.arrayContaining(Object.keys(metadata)));
    expect(parsed.architecture_overview.components).toEqual([{ name: 'src', kind: 'directory' }]);
    expect(parsed.critical_paths[0]!.reason).toEqual({ endpoints: 1, crons: 0, imports: 0, imported_by: 2 });
  });

  it('rejects the old free-form format and a model call count above 1', () => {
    expect(Onboarding.safeParse({ sections: [{ title: 'x', body: 'y' }] }).success).toBe(false);
    expect(Onboarding.safeParse({ ...tour, metadata: { ...metadata, llm_calls: 2 } }).success).toBe(false);
    expect(Onboarding.safeParse({ ...tour, metadata: { ...metadata, status: 'weird' } }).success).toBe(false);
  });

  it('the GET response allows tour: null with a generation state', () => {
    const res = OnboardingResponse.parse({
      tour: null, stale: false, stale_reasons: [], index_sha: null,
      generation: { state: 'idle', started_at: null, reasons: [] },
    });
    expect(res.tour).toBeNull();
  });
});
