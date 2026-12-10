/* Pure helpers of the Conventions page, card and modal (SPEC-20 AC-17, AC-19, AC-20, AC-33, AC-34, AC-42, AC-44). */
import { describe, it, expect } from "vitest";
import { candidate, scanFixture } from "@/test/conventions-harness";
import { bulkActionsFor, counts, droppedBreakdown, evidenceRef, filterCandidates, scanErrorKey, scanErrorProvider, scanTime } from "./helpers";
import { canSaveRule, evidenceHref, evidenceLabel, percent } from "./_components/ConventionCard/helpers";
import { buildDefaultBody, initialChecked, isSlug, nameExists } from "./_components/CreateSkillModal/helpers";

describe("page helpers", () => {
  it("counts by status, and offers Accept/Reject all while pending exist, Deselect all only when nothing is pending and an accepted one is in no skill", () => {
    const list = [
      candidate({ id: "a", status: "pending" }),
      candidate({ id: "b", status: "accepted" }),
      candidate({ id: "c", status: "accepted", skill: { id: "s", name: "n" } }),
      candidate({ id: "d", status: "rejected" }),
    ];
    const c = counts(list);
    // all / pending / accepted / rejected, and accepted candidates without a skill
    expect(c).toEqual({ all: 4, pending: 1, accepted: 2, rejected: 1, acceptedInNoSkill: 1 });
    expect(filterCandidates(list, "accepted").map((x) => x.id)).toEqual(["b", "c"]);
    // pending exist → decide buttons only
    expect(bulkActionsFor(c)).toEqual({ decide: true, deselect: false });
    // nothing pending → Deselect all (only because one accepted is still free)
    expect(bulkActionsFor(counts(list.slice(1)))).toEqual({ decide: false, deselect: true });
    // all accepted ones are in a skill → no bulk button at all
    expect(bulkActionsFor(counts([list[2]!]))).toEqual({ decide: false, deselect: false });
  });

  it("maps a scan error to its message key: known codes, 429 by status, anything else generic; reads the provider from details", () => {
    // a known code has its own message
    expect(scanErrorKey("no_api_key", 400)).toBe("errors.no_api_key");
    // the rate-limit response has no scan code, only a status
    expect(scanErrorKey(undefined, 429)).toBe("errors.rate_limited");
    // an unknown code must not leak as a raw key
    expect(scanErrorKey("weird", 500)).toBe("errors.generic");
    expect(scanErrorProvider({ provider: "anthropic" })).toBe("anthropic");
    expect(scanErrorProvider(null)).toBe("");
  });

  it("links evidence to the scan commit, falling back to the default branch; lists only non-zero drop reasons", () => {
    // the commit pins the line numbers
    expect(evidenceRef(scanFixture({ sha: "abc" }), "main")).toBe("abc");
    expect(evidenceRef(null, "main")).toBe("main");
    const d = droppedBreakdown({ ...scanFixture().dropped, secret_like: 2, duplicate: 1 });
    // zero reasons are not listed, the total adds up
    expect(d).toEqual({ total: 3, reasons: [{ reason: "secret_like", count: 2 }, { reason: "duplicate", count: 1 }] });
  });
});

describe("card helpers", () => {
  it("builds a GitHub link with the line range (a single line without a range) and an encoded path", () => {
    const multi = candidate({ evidence_path: "src/a b.ts", evidence_start_line: 5, evidence_end_line: 9 });
    // multi-line range, encoded segment
    expect(evidenceHref("acme/api", "abc", multi)).toBe("https://github.com/acme/api/blob/abc/src/a%20b.ts#L5-L9");
    expect(evidenceLabel(multi)).toBe("src/a b.ts:5-9");
    // one line is #L5, and a candidate without lines links the file
    expect(evidenceHref("acme/api", "abc", candidate({ evidence_start_line: 5, evidence_end_line: 5 }))).toMatch(/#L5$/);
    expect(evidenceHref("acme/api", "abc", candidate({ evidence_start_line: null, evidence_end_line: null }))).not.toContain("#");
  });

  it("rounds confidence to a whole percent and allows saving a rule of 1–500 characters after trimming", () => {
    // 0.876 shows as 88
    expect(percent(0.876)).toBe(88);
    expect(canSaveRule("   ")).toBe(false);
    expect(canSaveRule("x".repeat(500))).toBe(true);
    expect(canSaveRule("x".repeat(501))).toBe(false);
  });
});

describe("modal helpers", () => {
  const texts = { intro: "INTRO", detectedIn: "Detected in" };

  it("orders categories by their best confidence and rules by confidence, and cites the evidence range", () => {
    const body = buildDefaultBody("repo-conventions", texts, [
      candidate({ id: "1", rule: "low ts", category: "typescript", confidence: 0.5 }),
      candidate({ id: "2", rule: "top style", category: "style", confidence: 0.95, evidence_path: "a.ts", evidence_start_line: 2, evidence_end_line: 4 }),
      candidate({ id: "3", rule: "high ts", category: "typescript", confidence: 0.8 }),
    ]);
    // style (0.95) section first; inside typescript the 0.8 rule precedes the 0.5 one
    expect(body.startsWith("# repo-conventions\n\nINTRO\n\n## style\n")).toBe(true);
    expect(body.indexOf("high ts")).toBeLessThan(body.indexOf("low ts"));
    expect(body).toContain("Detected in `a.ts:2-4`.");
  });

  it("checks only accepted candidates that are in no skill; validates slugs and finds an existing skill name", () => {
    // those already in a skill start unchecked
    expect([...initialChecked([candidate({ id: "a" }), candidate({ id: "b", skill: { id: "s", name: "n" } })])]).toEqual(["a"]);
    expect(isSlug("repo-conventions")).toBe(true);
    expect(isSlug("Repo Conventions")).toBe(false);
    expect(isSlug("a--b")).toBe(false);
    expect(nameExists(" repo-conventions ", [{ name: "repo-conventions" }])).toBe(true);
    expect(nameExists("other", undefined)).toBe(false);
  });
});

describe("scanTime", () => {
  const now = Date.parse("2026-12-10T17:23:00Z");

  it("compares a scan with the current clock", () => {
    // a finished scan keeps its own time, so the page can say "1 minute ago"
    expect(scanTime("2026-12-10T17:22:00Z", now)).toEqual([now - 60_000, now]);
  });

  it("never puts a scan in the future", () => {
    // a server clock ahead of the browser reads as "now", not "in N minutes"
    expect(scanTime("2026-12-10T18:09:00Z", now)).toEqual([now, now]);
  });
});
