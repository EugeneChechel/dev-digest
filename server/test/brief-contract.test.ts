/**
 * T7 — PR brief contracts: both `@devdigest/shared` copies identical, the record shape,
 * and the stale rules of the stored brief (SPEC-17 AC-10, AC-22, AC-25, AC-26, AC-32, AC-43,
 * AC-50, AC-55…AC-58; NFR-4).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PrBrief, PrBriefRecord, PrFile } from '@devdigest/shared';
import { parseStoredBrief, staleReasons, withStale } from '../src/modules/brief/helpers.js';

const contract = (side: 'server' | 'client', name: string) =>
  readFileSync(fileURLToPath(new URL(`../../${side}/src/vendor/shared/contracts/${name}`, import.meta.url)));

const record = (): PrBriefRecord => ({
  summary: 's',
  risks: [{ kind: 'auth', title: 't', explanation: 'e', severity: 'high', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 3, reason: 'r' }],
  inputs: [{ name: 'title', status: 'used', reason: null, note: null }],
  metadata: {
    head_sha: 'sha1',
    generated_at: '2026-12-06T00:00:00Z',
    generator_version: 1,
    provider: 'openai',
    model: 'gpt-4.1',
    llm_calls: 1,
    input_tokens: 10,
    tokens_in: 10,
    tokens_out: 5,
    cost_usd: null,
    truncated: false,
    dropped: { risks: 0, review_focus: 0 },
    stale: false,
    stale_reasons: [],
  },
});

describe('shared contracts', () => {
  it.each(['brief.ts', 'pr-brief.ts', 'platform.ts'])('%s is byte-identical in the server and client copies', (name) => {
    expect(contract('server', name).equals(contract('client', name))).toBe(true);
  });

  it('a brief written before summary/review_focus existed still parses as PrBrief', () => {
    const old = {
      intent: { intent: 'i', in_scope: [], out_of_scope: [] },
      blast: { changed_symbols: [], downstream: [], summary: '' },
      risks: { risks: [] },
      history: { history: [] },
    };
    expect(PrBrief.safeParse(old).success).toBe(true);
    expect(PrBrief.safeParse({ ...old, summary: 's', review_focus: [{ file: 'a', line: 1, reason: 'r' }] }).success).toBe(true);
  });

  it('PrBriefRecord requires ≥ 1 file per risk and line ≥ 1, and llm_calls of 0 or 1', () => {
    expect(PrBriefRecord.safeParse(record()).success).toBe(true);
    const noFiles = record();
    noFiles.risks[0]!.file_refs = [];
    expect(PrBriefRecord.safeParse(noFiles).success).toBe(false);
    const line0 = record();
    line0.review_focus[0]!.line = 0;
    expect(PrBriefRecord.safeParse(line0).success).toBe(false);
    const two = record();
    two.metadata.llm_calls = 2;
    expect(PrBriefRecord.safeParse(two).success).toBe(false);
  });

  it('PrFile parses without a status and with status: null (rows before migration 0014)', () => {
    expect(PrFile.safeParse({ path: 'a', additions: 1, deletions: 0 }).success).toBe(true);
    expect(PrFile.safeParse({ path: 'a', additions: 1, deletions: 0, status: null }).success).toBe(true);
    expect(PrFile.safeParse({ path: 'a', additions: 1, deletions: 0, status: 'renamed' }).success).toBe(true);
    expect(PrFile.safeParse({ path: 'a', additions: 1, deletions: 0, status: 'weird' }).success).toBe(false);
  });
});

describe('stored brief rules', () => {
  it('a stored value that no longer parses (or is absent) is null', () => {
    expect(parseStoredBrief(undefined)).toBeNull();
    expect(parseStoredBrief({ summary: 'old shape' })).toBeNull();
    expect(parseStoredBrief(record())).not.toBeNull();
  });

  it('stale: head moved and generator version changed are reasons; the model is not part of the check', () => {
    expect(staleReasons(record(), 'sha1', 1)).toEqual([]);
    expect(staleReasons(record(), 'sha2', 1)).toEqual(['head_moved']);
    expect(staleReasons(record(), 'sha1', 2)).toEqual(['generator_changed']);
    expect(staleReasons(record(), 'sha2', 2)).toEqual(['head_moved', 'generator_changed']);
    const other = record();
    other.metadata.model = 'a-different-model';
    other.metadata.provider = 'anthropic';
    expect(withStale(other, 'sha1', 1).metadata).toMatchObject({ stale: false, stale_reasons: [] });
  });
});
