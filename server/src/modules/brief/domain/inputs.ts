import type {
  BlastRadiusResponse,
  BriefInput,
  BriefInputName,
  BriefInputStatus,
  BriefMissingReason,
  PrFile,
  PrIntentRecord,
} from '@devdigest/shared';
import { MAX_BLAST_CALLER_FILES, MAX_BLAST_SYMBOLS } from '../constants.js';
import type { BlastFacts, InputResult, IntentFacts, IssueFacts, SpecDoc } from '../types.js';

/** Status and facts of each brief input. Pure: the service fetches, these decide (S17 Reference "Brief inputs"). */

const entry = (
  name: BriefInputName,
  status: BriefInputStatus,
  reason: BriefMissingReason | null = null,
  note: BriefInput['note'] = null,
): BriefInput => ({ name, status, reason, note });

const missing = <T>(name: BriefInputName, reason: BriefMissingReason): InputResult<T> => ({
  input: entry(name, 'missing', reason),
  facts: null,
});

export function titleInput(title: string): InputResult<string> {
  return { input: entry('title', 'used'), facts: title };
}

export function descriptionInput(body: string | null | undefined): InputResult<string> {
  const text = (body ?? '').trim();
  return text ? { input: entry('description', 'used'), facts: text } : missing('description', 'empty');
}

export function intentInput(record: PrIntentRecord | null): InputResult<IntentFacts> {
  if (!record) return missing('intent', 'not_derived');
  return {
    input: entry('intent', record.stale ? 'used_stale' : 'used'),
    facts: {
      intent: record.intent,
      inScope: record.in_scope,
      outOfScope: record.out_of_scope,
      riskAreas: record.risk_areas.map((r) => `${r.kind}: ${r.label}`),
      confidence: record.confidence,
      stale: record.stale,
    },
  };
}

/** Facts of a blast map; `'error'` = the blast read threw. */
export function blastInput(resp: BlastRadiusResponse | 'error'): InputResult<BlastFacts> {
  if (resp === 'error') return missing('blast', 'index_failed');
  if (resp.degraded && (resp.reason === 'flag_off' || resp.reason === 'index_failed' || resp.reason === 'no_data')) {
    return missing('blast', resp.reason);
  }
  const note = resp.degraded && (resp.reason === 'index_partial' || resp.reason === 'repo_too_large') ? resp.reason : null;
  const counts = new Map<string, number>();
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  for (const d of resp.downstream) {
    for (const c of d.callers) counts.set(c.file, (counts.get(c.file) ?? 0) + 1);
    for (const e of d.endpoints_affected) endpoints.add(e);
    for (const c of d.crons_affected) crons.add(c);
  }
  const callerFiles = [...counts.entries()]
    .map(([file, callers]) => ({ file, callers }))
    .sort((a, b) => b.callers - a.callers || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .slice(0, MAX_BLAST_CALLER_FILES);
  return {
    input: entry('blast', 'used', null, note),
    facts: {
      summary: resp.summary,
      symbols: resp.changed_symbols.slice(0, MAX_BLAST_SYMBOLS),
      callerFiles,
      endpoints: [...endpoints].sort(),
      crons: [...crons].sort(),
    },
  };
}

/** The first linked issue: closing keywords in the text win over GitHub's closing references (A-2). */
export function pickLinkedIssue(textRefs: readonly number[], graphqlRefs: readonly number[]): number | null {
  return textRefs[0] ?? graphqlRefs[0] ?? null;
}

export function linkedIssueInput(issue: IssueFacts | 'none' | 'unavailable'): InputResult<IssueFacts> {
  if (issue === 'none') return missing('linked_issue', 'none_found');
  if (issue === 'unavailable') return missing('linked_issue', 'github_unavailable');
  return { input: entry('linked_issue', 'used'), facts: issue };
}

/** Context documents: each path once, in path order. `'not_available'` = project context is not implemented. */
export function specsInput(docs: readonly SpecDoc[] | 'not_available'): InputResult<SpecDoc[]> {
  if (docs === 'not_available') return missing('specs', 'not_available');
  const byPath = new Map<string, SpecDoc>();
  for (const d of docs) if (!byPath.has(d.path)) byPath.set(d.path, d);
  const sorted = [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return sorted.length === 0
    ? missing('specs', 'none_attached')
    : { input: entry('specs', 'used'), facts: sorted };
}

/** Status precedence `missing > used_stale > truncated > used`. */
export function applyStatusPrecedence(input: BriefInput, truncated: boolean): BriefInput {
  if (input.status === 'missing' || input.status === 'used_stale') return input;
  return truncated ? { ...input, status: 'truncated' } : input;
}

/** Paths a risk may name: PR files, plus (blast not missing) changed-symbol files and caller files of the full map (A-7). */
export function allowedRiskPaths(
  prFiles: readonly Pick<PrFile, 'path'>[],
  blast: BlastRadiusResponse | null,
): Set<string> {
  const out = new Set(prFiles.map((f) => f.path));
  if (blast) {
    for (const s of blast.changed_symbols) out.add(s.file);
    for (const d of blast.downstream) for (const c of d.callers) out.add(c.file);
  }
  return out;
}
