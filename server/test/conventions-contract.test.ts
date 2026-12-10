/**
 * Conventions extractor contracts: both `@devdigest/shared` copies carry the same block,
 * the request bodies reject bad input, and `accepted` mirrors `status`
 * (SPEC-19 AC-26, AC-38, AC-41, AC-54, AC-55, AC-71; SPEC-20 NFR-4).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ConventionBulkRequest,
  ConventionCandidate,
  ConventionCandidatePatch,
  ConventionSkillRequest,
  SKILL_NAME_MAX,
} from '@devdigest/shared';
import { toCandidateDto } from '../src/modules/conventions/domain/status.js';
import type { CandidateRecord } from '../src/modules/conventions/types.js';

const block = (side: 'server' | 'client') => {
  const text = readFileSync(fileURLToPath(new URL(`../../${side}/src/vendor/shared/contracts/knowledge.ts`, import.meta.url)), 'utf8');
  const a = text.indexOf('// ---- Conventions ----');
  const b = text.indexOf('// ---- Agents ----');
  return text.slice(a, b);
};

const UUID = '3f1c2a52-4d1e-4a52-9a43-0b1f5c2d9e10';
const skillReq = (over: Record<string, unknown> = {}) => ({
  name: 'repo-conventions',
  description: 'd',
  body: '# b',
  enabled: false,
  candidate_ids: [UUID],
  ...over,
});

describe('conventions contracts', () => {
  it('the Conventions block is identical in the server and client copies', () => {
    // a drifted copy would let the UI and the API disagree on the shape
    expect(block('server').length).toBeGreaterThan(500);
    expect(block('server')).toBe(block('client'));
  });

  it('the skill request needs a lowercase-hyphen slug, defaults type to convention and allows an empty id list', () => {
    // slug rule
    expect(ConventionSkillRequest.safeParse(skillReq({ name: 'Repo Conventions' })).success).toBe(false);
    expect(ConventionSkillRequest.safeParse(skillReq({ name: 'a'.repeat(SKILL_NAME_MAX + 1) })).success).toBe(false);
    expect(ConventionSkillRequest.safeParse(skillReq({ candidate_ids: ['nope'] })).success).toBe(false);
    // the type defaults and an empty list parses (the service answers conventions_invalid_candidates, AC-51)
    const ok = ConventionSkillRequest.parse(skillReq({ candidate_ids: [] }));
    expect(ok.type).toBe('convention');
    expect(ok.candidate_ids).toEqual([]);
  });

  it('the patch needs at least one field and rejects an empty or over-long rule; bulk accepts only known actions', () => {
    // empty body, blank rule, 501 chars → all invalid
    expect(ConventionCandidatePatch.safeParse({}).success).toBe(false);
    expect(ConventionCandidatePatch.safeParse({ rule: '   ' }).success).toBe(false);
    expect(ConventionCandidatePatch.safeParse({ rule: 'x'.repeat(501) }).success).toBe(false);
    expect(ConventionCandidatePatch.safeParse({ status: 'accepted' }).success).toBe(true);
    // the three bulk actions only
    expect(ConventionBulkRequest.safeParse({ action: 'reset_accepted' }).success).toBe(true);
    expect(ConventionBulkRequest.safeParse({ action: 'delete_all' }).success).toBe(false);
  });

  it.each(['pending', 'accepted', 'rejected'] as const)('a %s candidate DTO has accepted === (status === accepted)', (status) => {
    const rec: CandidateRecord = {
      id: UUID,
      repoId: 'r',
      rule: 'r',
      category: 'general',
      evidencePath: 'a.ts',
      evidenceStartLine: 1,
      evidenceEndLine: 2,
      evidenceSnippet: 's',
      confidence: 0.5,
      status,
      edited: false,
      skill: null,
    };
    const dto = toCandidateDto(rec);
    // the legacy boolean stays in sync for old consumers
    expect(ConventionCandidate.safeParse(dto).success).toBe(true);
    expect(dto.accepted).toBe(status === 'accepted');
  });
});
