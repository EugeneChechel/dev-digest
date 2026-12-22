// Covers (S23 AC-32 / AC-33, groupFindings in the review engine):
//   - S23 AC-32: a finding joins the first group holding ANY matching finding (a bridging finding links groups)
//   - S23 AC-32: every member of a group is returned, in input order, with its source
//   - S23 AC-33: the strongest member is the highest severity, then the highest confidence
//   - S23 AC-32: different file or too far apart never groups; a lone finding is its own group
import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { groupFindings } from '../src/index.js';

function f(over: Partial<Finding> = {}): Finding {
  return {
    id: 'f1',
    severity: 'WARNING',
    category: 'bug',
    title: 'Null check missing on user lookup',
    file: 'src/users.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'r',
    confidence: 0.6,
    ...over,
  } as Finding;
}

describe('groupFindings', () => {
  it('S23 AC-32: a bridging finding joins findings that do not match each other directly', () => {
    const a = f({ id: 'a', start_line: 10, end_line: 12 });
    // 14..15 is 2 lines from `a`, so it matches `a`
    const bridge = f({ id: 'b', start_line: 14, end_line: 15 });
    // 17..18 is 5 lines from `a` (no match) but 2 from `bridge`
    const far = f({ id: 'c', start_line: 17, end_line: 18 });

    const groups = groupFindings([
      { source: 'run-1', findings: [a] },
      { source: 'run-2', findings: [bridge] },
      { source: 'run-3', findings: [far] },
    ]);

    // all three end up in one group through the bridge
    expect(groups).toHaveLength(1);
    // every member is kept, in input order, with the source that raised it
    expect(groups[0]!.members.map((m) => [m.source, m.finding.id])).toEqual([
      ['run-1', 'a'],
      ['run-2', 'b'],
      ['run-3', 'c'],
    ]);
  });

  it('S23 AC-33: the strongest member is the highest severity, then the highest confidence', () => {
    const groups = groupFindings([
      { source: 'x', findings: [f({ id: 'low', severity: 'SUGGESTION', confidence: 0.99 })] },
      { source: 'y', findings: [f({ id: 'warn-weak', severity: 'WARNING', confidence: 0.4 })] },
      { source: 'z', findings: [f({ id: 'warn-strong', severity: 'WARNING', confidence: 0.9 })] },
    ]);

    // severity beats confidence; at equal severity the more confident one wins
    expect(groups[0]!.strongest.id).toBe('warn-strong');
    // the weaker findings stay in the group as members
    expect(groups[0]!.members).toHaveLength(3);
  });

  it('S23 AC-32: other files and distant lines form their own groups, in order of appearance', () => {
    const groups = groupFindings([
      {
        source: 'x',
        findings: [
          f({ id: 'a' }),
          f({ id: 'other-file', file: 'src/other.ts' }),
          // 4 lines past the end of `a` (12) and an unrelated title and category
          f({ id: 'distant', start_line: 17, end_line: 17, category: 'style', title: 'Rename variable' }),
        ],
      },
    ]);

    // three separate groups, first seen first
    expect(groups.map((g) => g.strongest.id)).toEqual(['a', 'other-file', 'distant']);
  });
});
