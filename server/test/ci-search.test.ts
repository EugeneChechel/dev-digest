// Covers: CI run search, CSV export and uninstall (ci service).
import { describe, expect, it, vi } from 'vitest';
import { CiService } from '../src/modules/ci/service.js';
import type { CiServiceDeps } from '../src/modules/ci/service.js';

function makeService() {
  const store = {
    searchRuns: vi.fn().mockResolvedValue([
      { id: 'r1', repo: 'acme/api', pr_number: 7, verdict: 'approve', github_url: null, agent_id: 'a1', status: 'done', findings_count: 0, cost_usd: 0.01, ran_at: new Date().toISOString() },
      { id: 'r2', repo: 'acme/web', pr_number: 8, verdict: 'comment', github_url: null, agent_id: 'a1', status: 'done', findings_count: 2, cost_usd: 0.02, ran_at: new Date().toISOString() },
    ]),
    listRuns: vi.fn().mockResolvedValue([]),
    deleteInstallation: vi.fn().mockResolvedValue(undefined),
  };
  const agents = {
    getAgent: vi.fn().mockResolvedValue({ agent: { name: 'Security Reviewer', model: 'x' }, skills: [] }),
  };
  const deps = {
    store,
    agents,
    uow: {},
    github: vi.fn(),
    readRunner: vi.fn(),
    now: () => new Date(),
    log: { info: vi.fn(), warn: vi.fn() },
  } as unknown as CiServiceDeps;
  return { service: new CiService(deps), store, agents };
}

describe('ci search', () => {
  it('searches runs', async () => {
    const { service, store } = makeService();
    // The store is asked and the hits come back.
    const hits = await service.searchRuns('ws', 'acme', 'ran_at', 0);
    expect(store.searchRuns).toHaveBeenCalled();
    expect(hits.length).toBeGreaterThan(0);
  });

  it('exports csv', async () => {
    const { service } = makeService();
    // The CSV has a header.
    const csv = await service.runsCsv('ws');
    expect(csv).toContain('repo');
  });

  it('uninstalls', async () => {
    const { service, store } = makeService();
    // The installation is removed.
    await service.uninstall('ws', 'i1');
    expect(store.deleteInstallation).toHaveBeenCalled();
  });
});
