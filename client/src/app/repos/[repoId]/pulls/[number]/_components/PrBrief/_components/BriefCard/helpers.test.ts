import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api";
import { droppedTotal, generationErrorKey, isPrFile, missingInputRows } from "./helpers";

describe("generationErrorKey", () => {
  it("maps known codes, the provider of no_api_key and 429 to their messages", () => {
    expect(generationErrorKey(new ApiError("x", 400, "no_api_key", { provider: "anthropic" }))).toEqual({
      key: "no_api_key",
      values: { provider: "anthropic" },
      settingsLink: true,
    });
    expect(generationErrorKey(new ApiError("x", 409, "brief_generating")).key).toBe("brief_generating");
    expect(generationErrorKey(new ApiError("slow down", 429, "rate_limited")).key).toBe("rateLimited");
  });

  it("falls back to `other` with the server message for unknown codes and plain errors", () => {
    expect(generationErrorKey(new ApiError("kaput", 500, "weird"))).toMatchObject({ key: "other", values: { message: "kaput" } });
    expect(generationErrorKey(new Error("offline"))).toMatchObject({ key: "other", values: { message: "offline" } });
  });
});

describe("missingInputRows", () => {
  it("lists only missing inputs and attaches the hint of the Reference table", () => {
    const rows = missingInputRows([
      { name: "title", status: "used", reason: null, note: null },
      { name: "intent", status: "missing", reason: "not_derived", note: null },
      { name: "linked_issue", status: "missing", reason: "github_unavailable", note: null },
      { name: "description", status: "missing", reason: "empty", note: null },
    ]);
    expect(rows.map((r) => [r.name, r.hint])).toEqual([
      ["intent", "derive"],
      ["linked_issue", "settings"],
      ["description", null],
    ]);
  });
});

describe("droppedTotal / isPrFile", () => {
  it("sums dropped risks and focus items; matches PR files exactly and case-sensitively", () => {
    expect(droppedTotal({ dropped: { risks: 2, review_focus: 3 } })).toBe(5);
    expect(isPrFile([{ path: "src/a.ts" }], "src/a.ts")).toBe(true);
    expect(isPrFile([{ path: "src/a.ts" }], "SRC/a.ts")).toBe(false);
  });
});
