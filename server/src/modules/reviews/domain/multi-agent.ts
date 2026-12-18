/**
 * Pure rules of a multi-agent run: totals, status, finding groups with per-agent
 * takes, and run estimates. No I/O; the service passes everything in.
 */
import { groupFindings } from '@devdigest/reviewer-core';
import type { Conflict, ConflictTake, FindingRecord, Severity } from '@devdigest/shared';
import { cutCodePoints } from '../../_shared/text.js';
import { CONFLICT_NOTE_MAX_CHARS } from '../constants.js';

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

export type ColumnStatus = 'running' | 'done' | 'failed' | 'cancelled';

// ---- totals / status ------------------------------------------------------

/** Longest known duration, sum of known costs, and whether a settled column lacks its cost. */
export function summarizeColumns(
  columns: { status: ColumnStatus; duration_ms: number | null; cost_usd: number | null }[],
): { total_duration_ms: number | null; total_cost_usd: number | null; cost_incomplete: boolean } {
  const durations = columns.flatMap((c) => (c.duration_ms == null ? [] : [c.duration_ms]));
  const costs = columns.flatMap((c) => (c.cost_usd == null ? [] : [c.cost_usd]));
  return {
    total_duration_ms: durations.length > 0 ? Math.max(...durations) : null,
    total_cost_usd: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
    cost_incomplete: columns.some((c) => c.status !== 'running' && c.cost_usd == null),
  };
}

/** `running` while any run is unfinished, else `done` (failed and cancelled runs also settle it). */
export function deriveMultiRunStatus(statuses: ColumnStatus[]): 'running' | 'done' {
  return statuses.some((s) => s === 'running') ? 'running' : 'done';
}

/** Stored run status text → column status; an unknown or missing value counts as failed. */
export function toColumnStatus(status: string | null): ColumnStatus {
  return status === 'running' || status === 'done' || status === 'cancelled' ? status : 'failed';
}

// ---- finding groups -------------------------------------------------------

/** Severity desc, then file, start line, id — the order findings enter grouping. */
export function compareFindings(a: FindingRecord, b: FindingRecord): number {
  return (
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
    a.file.localeCompare(b.file) ||
    a.start_line - b.start_line ||
    a.id.localeCompare(b.id)
  );
}

export interface GroupingColumn {
  run_id: string;
  agent_id: string | null;
  agent_name: string;
  /** True when a review of this run is stored (even one without findings). */
  has_review: boolean;
  findings: FindingRecord[];
}

/** Strongest first: severity, then confidence; equal ones keep their order. */
function strongestFirst(findings: FindingRecord[]): FindingRecord[] {
  return [...findings].sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence,
  );
}

/**
 * Groups of matching findings across the columns, in a stable order. No groups
 * while the run is unfinished or fewer than two columns hold a review.
 */
export function buildConflicts(columns: GroupingColumn[], running: boolean): Conflict[] {
  if (running || columns.filter((c) => c.has_review).length < 2) return [];

  const groups = groupFindings(
    columns.map((c) => ({ source: c.run_id, findings: [...c.findings].sort(compareFindings) })),
  );

  const conflicts = groups.map((g) => {
    const takes: ConflictTake[] = columns.map((c) => {
      const own = strongestFirst(g.members.filter((m) => m.source === c.run_id).map((m) => m.finding));
      const top = own[0];
      const base = { run_id: c.run_id, agent_id: c.agent_id, persona: c.agent_name };
      if (top) {
        return {
          ...base,
          verdict: top.severity,
          note: cutCodePoints(top.rationale, CONFLICT_NOTE_MAX_CHARS),
          finding_ids: own.map((f) => f.id),
        };
      }
      return { ...base, verdict: c.has_review ? 'ignored' : 'no_result', note: '', finding_ids: [] };
    });

    const verdicts = takes.map((t) => t.verdict).filter((v) => v !== 'no_result');
    const disagreement = verdicts.includes('ignored') || new Set(verdicts).size > 1;

    const all = g.members.map((m) => m.finding);
    return {
      conflict: {
        file: g.strongest.file,
        start_line: Math.min(...all.map((f) => f.start_line)),
        end_line: Math.max(...all.map((f) => f.end_line)),
        title: g.strongest.title,
        disagreement,
        takes,
      } satisfies Conflict,
      severity: g.strongest.severity,
      minId: all.map((f) => f.id).reduce((a, b) => (a.localeCompare(b) <= 0 ? a : b)),
    };
  });

  return conflicts
    .sort(
      (a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        a.conflict.file.localeCompare(b.conflict.file) ||
        a.conflict.start_line - b.conflict.start_line ||
        a.minId.localeCompare(b.minId),
    )
    .map((c) => c.conflict);
}

// ---- estimates ------------------------------------------------------------

/** Median of the values; the mean of the two middle ones for an even count; null when empty. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Duration and cost estimate from an agent's sample runs; null (never 0) when nothing is known. */
export function estimateFromRuns(
  runs: { duration_ms: number | null; cost_usd: number | null }[],
): { duration_ms: number | null; cost_usd: number | null; runs_used: number } {
  const duration = median(runs.flatMap((r) => (r.duration_ms == null ? [] : [r.duration_ms])));
  return {
    duration_ms: duration == null ? null : Math.round(duration),
    cost_usd: median(runs.flatMap((r) => (r.cost_usd == null ? [] : [r.cost_usd]))),
    runs_used: runs.length,
  };
}
