import type { BlastRadiusResponse, PrIntentRecord } from '@devdigest/shared';

/** Minimal valid stored intent. */
export function intentRecord(over: Partial<PrIntentRecord> = {}): PrIntentRecord {
  return {
    intent: 'Rate-limit public endpoints to stop abuse.',
    in_scope: ['limiter middleware'],
    out_of_scope: ['per-user quotas'],
    risk_areas: [{ kind: 'config', label: 'New env var' }],
    confidence: 'high',
    inferred: false,
    pr_id: 'pr-1',
    head_sha: 'sha1',
    provider: 'openai',
    model: 'gpt-4.1-mini',
    prompt_version: 1,
    sources: [],
    warnings: [],
    tokens_in: 1,
    tokens_out: 1,
    cost_usd: null,
    duration_ms: 1,
    computed_at: '2026-12-06T00:00:00Z',
    stale: false,
    ...over,
  };
}

/** A non-degraded blast map: one changed symbol, two caller files, one endpoint, one cron. */
export function blastResponse(over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    changed_symbols: [{ name: 'alpha', file: 'src/lib.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'alpha',
        rank: 1,
        callers: [
          { name: 'svc', file: 'src/svc.ts', line: 4, depth: 1, via: 'alpha' },
          { name: 'route', file: 'src/routes.ts', line: 9, depth: 2, via: 'svc' },
          { name: 'svc2', file: 'src/svc.ts', line: 20, depth: 1, via: 'alpha' },
        ],
        endpoints_affected: ['GET /x'],
        crons_affected: ['nightly'],
      },
    ],
    summary: 'alpha is used by 2 files',
    stats: { symbols: 1, callers: 3, indirect_callers: 1, endpoints: 1, crons: 1 },
    degraded: false,
    reason: null,
    ref: 'cafebabe',
    max_callers_per_symbol: 50,
    max_depth: 3,
    facts_by_file: {},
    ...over,
  };
}
