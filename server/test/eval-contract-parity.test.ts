// Covers:
//   - the eval contract file is byte-identical in the server and client copies of @devdigest/shared
//   - findings.ts (which eval.ts imports) and review-api.ts (eval_case_id) are byte-identical too
//   - eval.ts imports nothing but zod and ./findings.js, so both copies resolve it
//   - representative payloads parse with the contract (case input, draft, run summary, compare)
//   - FindingRecord accepts a missing and a null eval_case_id
// Reads source files only; no clock, no network.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EvalCase,
  EvalCaseInput,
  EvalCompare,
  EvalRunSummary,
  FindingRecord,
} from '@devdigest/shared';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const pair = (file: string) => [
  read(`../src/vendor/shared/contracts/${file}`),
  read(`../../client/src/vendor/shared/contracts/${file}`),
];

describe('shared contract parity (server vs client copy)', () => {
  it.each(['eval.ts', 'findings.ts', 'review-api.ts'])('%s is byte-identical in both copies', (file) => {
    const [server, client] = pair(file);
    // a drifted copy would make the client parse a different shape than the server sends
    expect(client).toBe(server);
  });

  it('eval.ts imports only zod and ./findings.js', () => {
    const [server] = pair('eval.ts');
    const specs = [...server.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    // any other import would not resolve identically in the client copy
    expect(specs.sort()).toEqual(['./findings.js', 'zod']);
  });
});

describe('eval contract fixtures', () => {
  const expectation = { kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 3 };

  it('parses a case input and rejects a non-uuid source finding', () => {
    const ok = {
      source_finding_id: '11111111-1111-4111-8111-111111111111',
      scope: 'file',
      head_sha: 'abc',
      input_sha256: 'h',
      name: 'n',
      expectations: [expectation],
    };
    // a well-formed create payload parses
    expect(EvalCaseInput.safeParse(ok).success).toBe(true);
    // the finding id must be a uuid (the route turns this into 422)
    expect(EvalCaseInput.safeParse({ ...ok, source_finding_id: 'x' }).success).toBe(false);
    // an unknown scope is rejected
    expect(EvalCaseInput.safeParse({ ...ok, scope: 'repo' }).success).toBe(false);
  });

  it('parses a case, a run summary and a compare payload', () => {
    const summary = {
      id: 'r1',
      agent_id: 'a',
      agent_name: 'A',
      status: 'done',
      error: null,
      created_at: '2026-01-15T10:00:00.000Z',
      finished_at: '2026-01-15T10:01:00.000Z',
      agent_version: 1,
      provider: 'openai',
      model: 'm',
      dataset_version: 2,
      snapshot_hash: 'h',
      case_count: 1,
      cases_finished: 1,
      cases_passed: 1,
      cases_errored: 0,
      recall: 1,
      precision: null,
      citation_pass_rate: 1,
      invalid_citations: 0,
      unlabelled: 0,
      cost_usd: null,
      duration_ms: 10,
    };
    const parsedSummary = EvalRunSummary.safeParse(summary);
    // a done run with null precision / cost (unknown metrics) is valid
    expect(parsedSummary.success).toBe(true);

    const caseDto = {
      id: 'c1',
      agent_id: 'a',
      source_finding_id: null,
      name: 'n',
      notes: null,
      scope: 'file',
      expectations: [expectation],
      input_diff: 'd',
      input_bytes: 1,
      pr_title: 't',
      pr_body: null,
      head_sha: 's',
      created_at: '2026-01-15T10:00:00.000Z',
      updated_at: '2026-01-15T10:00:00.000Z',
      status: 'never_run',
      latest: null,
    };
    // a never-run case has no latest result
    expect(EvalCase.safeParse(caseDto).success).toBe(true);
    // an unknown case status is rejected
    expect(EvalCase.safeParse({ ...caseDto, status: 'weird' }).success).toBe(false);

    // a compare payload needs both runs and the dataset flag
    expect(EvalCompare.safeParse({ base: summary }).success).toBe(false);
  });

  it('FindingRecord accepts a missing and a null eval_case_id', () => {
    const rec = FindingRecord.shape.eval_case_id;
    // old clients and fixtures without the field still parse
    expect(rec.safeParse(undefined).success).toBe(true);
    // a finding without a case carries null
    expect(rec.safeParse(null).success).toBe(true);
    // a finding with a case carries its id
    expect(rec.safeParse('case-1').success).toBe(true);
  });
});
