// Covers (SPEC-23 domain rules of a multi-agent run, pure functions):
//   - S23 AC-32/AC-33: bridge finding → one group; group file/range/title come from the members/strongest
//   - S23 AC-34/AC-35: one take per column in column order; highest severity, all ids, note cut to 200 chars
//   - S23 AC-36/AC-37: reviewed column without a finding → `ignored`; column without a review → `no_result`
//   - S23 AC-38: disagreement when any take is ignored or severities differ; `no_result` is left out
//   - S23 AC-39: no groups while running or with fewer than two reviewed columns
//   - S23 AC-40: stable order: severity, file, start line, smallest finding id
//   - S23 AC-23/AC-24/AC-25: longest duration, summed known costs (null when none), cost_incomplete
//   - S23 AC-42/AC-43/AC-44: median of durations and costs; null (never 0) with nothing known
import { describe, it, expect } from 'vitest';
import type { FindingRecord } from '@devdigest/shared';
import {
  buildConflicts,
  estimateFromRuns,
  median,
  summarizeColumns,
  type GroupingColumn,
} from '../src/modules/reviews/domain/multi-agent.js';

function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: 'f-1',
    review_id: 'r-1',
    severity: 'WARNING',
    category: 'bug',
    title: 'Null check missing on user lookup',
    file: 'src/users.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'The lookup can return undefined.',
    confidence: 0.6,
    accepted_at: null,
    dismissed_at: null,
    ...over,
  } as FindingRecord;
}

function col(name: string, findings: FindingRecord[], has_review = true): GroupingColumn {
  return { run_id: `run-${name}`, agent_id: `agent-${name}`, agent_name: name, has_review, findings };
}

describe('buildConflicts', () => {
  it('S23 AC-32 / AC-33 / AC-34 / AC-35: a bridging finding makes one group; takes are per column with strongest note and all ids', () => {
    const a = col('A', [finding({ id: 'a1', start_line: 10, end_line: 12, severity: 'WARNING', rationale: 'warn' })]);
    const b = col('B', [
      // matches a1 (2 lines away) and carries the group's range further down
      finding({ id: 'b1', start_line: 14, end_line: 15, severity: 'CRITICAL', title: 'Null check missing', rationale: 'x'.repeat(250) }),
      // second finding of B in the same group: weaker, same agent
      finding({ id: 'b2', start_line: 13, end_line: 13, severity: 'SUGGESTION', rationale: 'minor' }),
    ]);
    // 17..18 is 5 lines from a1 but 2 from b1: joins through the bridge
    const c = col('C', [finding({ id: 'c1', start_line: 17, end_line: 18, severity: 'WARNING' })]);

    const out = buildConflicts([a, b, c], false);

    // one group holds all four findings
    expect(out).toHaveLength(1);
    // the group takes file and title from its strongest finding and spans lowest start to highest end
    expect(out[0]).toMatchObject({ file: 'src/users.ts', start_line: 10, end_line: 18, title: 'Null check missing' });
    // one take per column, in column order
    expect(out[0]!.takes.map((t) => t.persona)).toEqual(['A', 'B', 'C']);
    const takeB = out[0]!.takes[1]!;
    // an agent with two findings in the group gets its highest severity and both ids, strongest first
    expect([takeB.verdict, takeB.finding_ids]).toEqual(['CRITICAL', ['b1', 'b2']]);
    // the note is the first 200 characters of the strongest finding's rationale
    expect(takeB.note).toBe('x'.repeat(200));
  });

  it('S23 AC-36 / AC-37 / AC-38: ignored and no_result takes; only ignored or differing severities are disagreements', () => {
    const hit = (id: string, severity: FindingRecord['severity']) => finding({ id, severity });
    const a = col('A', [hit('a1', 'CRITICAL')]);
    const b = col('B', [], true); // reviewed, found nothing here
    const c = col('C', [], false); // failed: no review

    const [withIgnored] = buildConflicts([a, b, c], false);
    // a reviewed agent that did not report the issue is `ignored` with an empty note
    expect(withIgnored!.takes[1]).toMatchObject({ verdict: 'ignored', note: '', finding_ids: [] });
    // a column without a stored review is `no_result` in every group
    expect(withIgnored!.takes[2]).toMatchObject({ verdict: 'no_result', finding_ids: [] });
    // an ignored take is a disagreement
    expect(withIgnored!.disagreement).toBe(true);

    const [differing] = buildConflicts([a, col('B2', [hit('b1', 'WARNING')]), c], false);
    // different severities are a disagreement even though no_result is left out
    expect(differing!.disagreement).toBe(true);

    const [same] = buildConflicts([a, col('B3', [hit('b2', 'CRITICAL')]), c], false);
    // equal severities plus a no_result column are NOT a disagreement
    expect(same!.disagreement).toBe(false);
  });

  it('S23 AC-39: no groups while running or with fewer than two reviewed columns', () => {
    const a = col('A', [finding({ id: 'a1' })]);
    const b = col('B', [finding({ id: 'b1' })]);

    // a running multi-agent run returns no groups
    expect(buildConflicts([a, b], true)).toEqual([]);
    // one reviewed column (the other failed) returns no groups
    expect(buildConflicts([a, col('B', [], false)], false)).toEqual([]);
  });

  it('S23 AC-40: groups are ordered severity, file, start line, then smallest finding id, whatever the input order', () => {
    const mk = (id: string, severity: FindingRecord['severity'], file: string, start: number) =>
      finding({ id, severity, file, start_line: start, end_line: start, category: `c-${id}`, title: `title ${id}` });
    const findingsA = [
      mk('w-b', 'WARNING', 'src/b.ts', 1),
      mk('c-z', 'CRITICAL', 'src/z.ts', 1),
      mk('w-a-9', 'WARNING', 'src/a.ts', 9),
      mk('w-a-2', 'WARNING', 'src/a.ts', 2),
    ];
    const run = (list: FindingRecord[]) =>
      buildConflicts([col('A', list), col('B', [finding({ id: 'zzz', file: 'src/none.ts', category: 'other', title: 'unrelated' })])], false).map(
        (c) => `${c.file}:${c.start_line}`,
      );

    const forward = run(findingsA);
    // highest severity first, then file, then start line
    expect(forward.slice(0, 4)).toEqual(['src/z.ts:1', 'src/a.ts:2', 'src/a.ts:9', 'src/b.ts:1']);
    // the same findings in the opposite input order give the same groups in the same order
    expect(run([...findingsA].reverse())).toEqual(forward);
  });
});

describe('summarizeColumns', () => {
  it('S23 AC-23 / AC-24 / AC-25: longest duration, sum of known costs, cost_incomplete only for a settled column without cost', () => {
    const out = summarizeColumns([
      { status: 'done', duration_ms: 1200, cost_usd: 0.01 },
      { status: 'done', duration_ms: 3400, cost_usd: 0.02 },
      { status: 'failed', duration_ms: null, cost_usd: null },
    ]);
    // total duration is the longest known one; total cost the sum of known ones
    expect([out.total_duration_ms, out.total_cost_usd]).toEqual([3400, 0.03]);
    // a settled column with unknown cost flags the total as incomplete
    expect(out.cost_incomplete).toBe(true);

    const running = summarizeColumns([{ status: 'running', duration_ms: null, cost_usd: null }]);
    // nothing known: totals are null, and a still-running column does not count as incomplete
    expect(running).toEqual({ total_duration_ms: null, total_cost_usd: null, cost_incomplete: false });
  });
});

describe('estimates', () => {
  it('S23 AC-42 / AC-43 / AC-44: median of known values (mean of the middle two when even); null, never 0, when nothing is known', () => {
    // odd count: the middle value
    expect(median([5, 1, 3])).toBe(3);
    // even count: the mean of the two middle values
    expect(median([4, 1, 3, 2])).toBe(2.5);

    // unknown costs are skipped, not counted as 0; runs_used counts the sample runs
    expect(
      estimateFromRuns([
        { duration_ms: 1000, cost_usd: 0.1 },
        { duration_ms: 3000, cost_usd: null },
        { duration_ms: 2000, cost_usd: 0.3 },
      ]),
    ).toEqual({ duration_ms: 2000, cost_usd: 0.2, runs_used: 3 });

    // no sample run (or none with a value) gives null estimates, never 0
    expect(estimateFromRuns([])).toEqual({ duration_ms: null, cost_usd: null, runs_used: 0 });
    expect(estimateFromRuns([{ duration_ms: null, cost_usd: null }])).toMatchObject({ duration_ms: null, cost_usd: null });
  });
});
