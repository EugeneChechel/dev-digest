import { describe, it, expect } from "vitest";
import { findNewSideLine, parsePatch } from "./helpers";

// new side: 8-9 context, 10-13 added, 14 context; one deleted line in between.
const PATCH = ["@@ -8,3 +8,7 @@", " a", " b", "-old", "+c", "+d", "+e", "+f", " g"].join("\n");

describe("findNewSideLine", () => {
  const lines = parsePatch(PATCH);

  it("returns the index of added and context lines by new-side number", () => {
    expect(lines[findNewSideLine(lines, 8)]).toMatchObject({ kind: "ctx", text: "a" });
    expect(lines[findNewSideLine(lines, 11)]).toMatchObject({ kind: "add", text: "d" });
  });

  it("returns -1 for a line the diff does not contain (never matches a deleted line or the hunk header)", () => {
    expect(findNewSideLine(lines, 99)).toBe(-1);
    expect(findNewSideLine(lines, 0)).toBe(-1);
    expect(findNewSideLine([], 1)).toBe(-1);
  });
});
