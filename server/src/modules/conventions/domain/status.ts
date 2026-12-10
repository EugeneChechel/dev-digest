/** Scan state and DTO mapping: pure, the clock arrives as a parameter. */
import type { ConventionCandidate, ConventionScan } from '@devdigest/shared';
import { SCAN_STALE_MS } from '../constants.js';
import type { CandidateRecord, ScanRecord } from '../types.js';

/** A `running` scan older than SCAN_STALE_MS is shown as failed with `scan_interrupted`. */
export function scanView(record: ScanRecord, nowMs: number): ScanRecord {
  if (record.status === 'running' && nowMs - record.startedAt.getTime() > SCAN_STALE_MS) {
    return { ...record, status: 'failed', error: 'scan_interrupted' };
  }
  return record;
}

/** Stale = both SHAs known and different (no index or flag off → never stale). */
export function isStale(lastDoneSha: string | null | undefined, indexSha: string | null | undefined): boolean {
  if (!lastDoneSha || !indexSha) return false;
  return lastDoneSha !== indexSha;
}

export function toCandidateDto(r: CandidateRecord): ConventionCandidate {
  return {
    id: r.id,
    rule: r.rule,
    category: r.category,
    evidence_path: r.evidencePath,
    evidence_start_line: r.evidenceStartLine,
    evidence_end_line: r.evidenceEndLine,
    evidence_snippet: r.evidenceSnippet,
    confidence: r.confidence,
    status: r.status,
    accepted: r.status === 'accepted',
    edited: r.edited,
    skill: r.skill,
  };
}

export function toScanDto(s: ScanRecord): ConventionScan {
  return {
    id: s.id,
    status: s.status,
    started_at: s.startedAt.toISOString(),
    finished_at: s.finishedAt ? s.finishedAt.toISOString() : null,
    sha: s.sha,
    sampled_files: s.sampledFiles,
    skipped_files: s.skippedFiles,
    index_status: s.indexStatus,
    proposed: s.proposed,
    kept: s.kept,
    dropped: s.dropped,
    error: s.error,
    provider: s.provider,
    model: s.model,
    llm_calls: s.llmCalls,
    tokens_in: s.tokensIn,
    tokens_out: s.tokensOut,
    cost_usd: s.costUsd,
  };
}
