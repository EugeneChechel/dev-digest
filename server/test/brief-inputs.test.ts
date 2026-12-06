/**
 * T2 — status and reason of each brief input (SPEC-17 AC-9…AC-21, AC-28, AC-10).
 * Pure domain functions; the service only fetches.
 */
import { describe, it, expect } from 'vitest';
import {
  allowedRiskPaths,
  applyStatusPrecedence,
  blastInput,
  descriptionInput,
  intentInput,
  linkedIssueInput,
  pickLinkedIssue,
  specsInput,
  titleInput,
} from '../src/modules/brief/domain/inputs.js';
import { MAX_BLAST_CALLER_FILES, MAX_BLAST_SYMBOLS } from '../src/modules/brief/constants.js';
import { blastResponse, intentRecord } from './helpers/brief-fixtures.js';

describe('title / description', () => {
  it('title is used; an empty or whitespace description is missing(empty)', () => {
    expect(titleInput('T').input).toEqual({ name: 'title', status: 'used', reason: null, note: null });
    for (const body of [null, undefined, '', '   \n ']) {
      expect(descriptionInput(body).input).toMatchObject({ name: 'description', status: 'missing', reason: 'empty' });
      expect(descriptionInput(body).facts).toBeNull();
    }
    expect(descriptionInput(' why ').facts).toBe('why');
  });
});

describe('intent', () => {
  it('no record → missing(not_derived); stale → used_stale; fresh → used', () => {
    expect(intentInput(null).input).toMatchObject({ status: 'missing', reason: 'not_derived' });
    expect(intentInput(intentRecord({ stale: true })).input.status).toBe('used_stale');
    const fresh = intentInput(intentRecord());
    expect(fresh.input.status).toBe('used');
    expect(fresh.facts?.riskAreas).toEqual(['config: New env var']);
  });
});

describe('blast', () => {
  it.each(['flag_off', 'index_failed', 'no_data'] as const)('degraded %s → missing with that reason, no facts', (reason) => {
    const r = blastInput(blastResponse({ degraded: true, reason }));
    expect(r.input).toMatchObject({ status: 'missing', reason, note: null });
    expect(r.facts).toBeNull();
  });

  it.each(['index_partial', 'repo_too_large'] as const)('degraded %s → used with that note', (reason) => {
    const r = blastInput(blastResponse({ degraded: true, reason }));
    expect(r.input).toMatchObject({ status: 'used', reason: null, note: reason });
    expect(r.facts).not.toBeNull();
  });

  it('a thrown read (forPull exception) → missing(index_failed)', () => {
    expect(blastInput('error').input).toMatchObject({ status: 'missing', reason: 'index_failed' });
  });

  it('healthy map: caller files sorted by caller count then path, endpoints and crons deduped', () => {
    const r = blastInput(blastResponse());
    expect(r.input).toMatchObject({ status: 'used', note: null });
    expect(r.facts?.callerFiles).toEqual([
      { file: 'src/svc.ts', callers: 2 },
      { file: 'src/routes.ts', callers: 1 },
    ]);
    expect(r.facts?.endpoints).toEqual(['GET /x']);
    expect(r.facts?.crons).toEqual(['nightly']);
  });

  it('caps changed symbols at 20 and caller files at 30', () => {
    const symbols = Array.from({ length: 40 }, (_, i) => ({ name: `s${i}`, file: `f${i}.ts`, kind: 'function' }));
    const callers = Array.from({ length: 50 }, (_, i) => ({ name: `c${i}`, file: `c${i}.ts`, line: 1, depth: 1, via: 's0' }));
    const base = blastResponse();
    const r = blastInput({ ...base, changed_symbols: symbols, downstream: [{ ...base.downstream[0]!, callers }] });
    expect(r.facts?.symbols).toHaveLength(MAX_BLAST_SYMBOLS);
    expect(r.facts?.callerFiles).toHaveLength(MAX_BLAST_CALLER_FILES);
  });
});

describe('linked issue', () => {
  it('closing keywords in the text win over GitHub closing references; none → null', () => {
    expect(pickLinkedIssue([7, 9], [3])).toBe(7);
    expect(pickLinkedIssue([], [3, 4])).toBe(3);
    expect(pickLinkedIssue([], [])).toBeNull();
  });

  it('none → missing(none_found); fetch failure → missing(github_unavailable); found → used', () => {
    expect(linkedIssueInput('none').input).toMatchObject({ status: 'missing', reason: 'none_found' });
    expect(linkedIssueInput('unavailable').input).toMatchObject({ status: 'missing', reason: 'github_unavailable' });
    expect(linkedIssueInput({ number: 1, title: 't', body: 'b' }).input.status).toBe('used');
  });
});

describe('specs', () => {
  it('project context absent → missing(not_available); present but empty → missing(none_attached)', () => {
    expect(specsInput('not_available').input).toMatchObject({ status: 'missing', reason: 'not_available' });
    expect(specsInput([]).input).toMatchObject({ status: 'missing', reason: 'none_attached' });
  });

  it('each path once (first wins), in path order', () => {
    const r = specsInput([
      { path: 'docs/b.md', text: 'b1' },
      { path: 'docs/a.md', text: 'a' },
      { path: 'docs/b.md', text: 'b2' },
    ]);
    expect(r.input.status).toBe('used');
    expect(r.facts).toEqual([
      { path: 'docs/a.md', text: 'a' },
      { path: 'docs/b.md', text: 'b1' },
    ]);
  });
});

describe('status precedence', () => {
  it('missing and used_stale are never downgraded to truncated; used becomes truncated', () => {
    const base = { name: 'intent', reason: null, note: null } as const;
    expect(applyStatusPrecedence({ ...base, status: 'used_stale' }, true).status).toBe('used_stale');
    expect(applyStatusPrecedence({ ...base, status: 'missing', reason: 'not_derived' }, true).status).toBe('missing');
    expect(applyStatusPrecedence({ ...base, status: 'used' }, true).status).toBe('truncated');
    expect(applyStatusPrecedence({ ...base, status: 'used' }, false).status).toBe('used');
  });
});

describe('allowedRiskPaths (AC-28)', () => {
  it('PR files only without blast; with blast also changed-symbol files and caller files', () => {
    const pr = [{ path: 'src/a.ts' }];
    expect([...allowedRiskPaths(pr, null)]).toEqual(['src/a.ts']);
    expect([...allowedRiskPaths(pr, blastResponse())].sort()).toEqual([
      'src/a.ts',
      'src/lib.ts',
      'src/routes.ts',
      'src/svc.ts',
    ]);
  });
});
