// Covers:
//   - activeRunOf: the newest queued / running run is resumed after a reload
//   - doneRuns: only finished runs, newest first
//   - metricDeltas: latest vs previous run, null when a side is unknown or there is no previous run
//   - comparePair: exactly two finished runs, older becomes base
//   - isStaleFor: stale flag comes from the dashboard row of that agent
//   - runPercent: progress in percent, 0 when nothing is planned
//   - trendPoints / trendDatasetVersions: finished runs oldest first, eval set changes flagged
// Pure rules: no fetch, no clock.
import { describe, it, expect } from "vitest";
import { runSummary } from "@/test/eval-harness";
import { activeRunOf, comparePair, doneRuns, isStaleFor, metricDeltas, runPercent, trendDatasetVersions, trendPoints } from "./helpers";

const older = runSummary({ id: "r1", created_at: "2026-01-14T09:00:00.000Z", recall: 0.5, precision: null });
const newer = runSummary({ id: "r2", created_at: "2026-01-15T09:00:00.000Z", recall: 0.75, precision: 1 });

describe("EvalsTab helpers", () => {
  it("activeRunOf finds the newest unfinished run", () => {
    const runs = [older, runSummary({ id: "q1", status: "queued", created_at: "2026-01-15T11:00:00.000Z" }), newer];
    // the queued run is the one to keep polling
    expect(activeRunOf(runs)?.id).toBe("q1");
    // no unfinished run means none
    expect(activeRunOf([older, newer])).toBeNull();
  });

  it("doneRuns keeps finished runs, newest first", () => {
    const runs = [older, runSummary({ id: "f", status: "failed" }), newer];
    // failed and queued runs are not metric sources
    expect(doneRuns(runs).map((r) => r.id)).toEqual(["r2", "r1"]);
  });

  it("metricDeltas compares latest with previous and is null when unknown", () => {
    const d = metricDeltas(newer, older);
    // recall rose by a quarter
    expect(d?.recall).toBeCloseTo(0.25);
    // a metric unknown on one side has no delta
    expect(d?.precision).toBeNull();
    // with no previous run there is nothing to compare
    expect(metricDeltas(newer, null)).toBeNull();
  });

  it("comparePair needs exactly two finished runs and puts the older one first", () => {
    const runs = [older, newer, runSummary({ id: "q", status: "queued" })];
    // selection order does not matter: the older run is the base
    expect(comparePair(["r2", "r1"], runs)).toMatchObject({ base: { id: "r1" }, head: { id: "r2" } });
    // one selected run is not a pair
    expect(comparePair(["r1"], runs)).toBeNull();
    // an unfinished run cannot be compared
    expect(comparePair(["r1", "q"], runs)).toBeNull();
  });

  it("isStaleFor reads the dashboard row of the agent", () => {
    const dashboard = {
      agents: [{ agent_id: "a1", stale: true }, { agent_id: "a2", stale: false }],
      recent_runs: [],
    } as never;
    // the stale flag of the requested agent
    expect(isStaleFor(dashboard, "a1")).toBe(true);
    expect(isStaleFor(dashboard, "a2")).toBe(false);
    // no dashboard yet is not stale
    expect(isStaleFor(undefined, "a1")).toBe(false);
  });

  it("runPercent rounds and guards against zero cases", () => {
    // one of three cases is 33 percent
    expect(runPercent(1, 3)).toBe(33);
    // nothing planned shows no progress
    expect(runPercent(0, 0)).toBe(0);
  });

  it("trendPoints orders finished runs oldest first and flags a changed eval set", () => {
    const third = runSummary({ id: "r3", created_at: "2026-01-16T09:00:00.000Z", snapshot_hash: "h2", dataset_version: 4 });
    const pts = trendPoints([third, runSummary({ id: "q", status: "queued" }), newer, older]);
    // queued runs are left out; the oldest run is #1
    expect(pts.map((p) => [p.id, p.n])).toEqual([["r1", 1], ["r2", 2], ["r3", 3]]);
    // only the run on a new eval set is flagged
    expect(pts.map((p) => p.datasetChanged)).toEqual([false, false, true]);
    // both eval set versions are reported for the warning
    expect(trendDatasetVersions(pts)).toEqual([3, 4]);
  });
});
