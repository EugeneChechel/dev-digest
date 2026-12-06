import { describe, it, expect } from "vitest";
import { buildDiffDeepLink, parseDiffDeepLink, tabSwitchSearch } from "./pr-deep-link";

const PATH = "/repos/r1/pulls/482";

describe("buildDiffDeepLink", () => {
  it("opens Files changed with an encoded file and line, keeping other params", () => {
    const url = buildDiffDeepLink(PATH, new URLSearchParams("tab=overview&x=1"), "src/config.ts", 12);
    const sp = new URL(url, "http://h").searchParams;
    expect(url.startsWith(`${PATH}?`)).toBe(true);
    expect(url).toContain("file=src%2Fconfig.ts");
    expect([sp.get("tab"), sp.get("file"), sp.get("line"), sp.get("x")]).toEqual(["diff", "src/config.ts", "12", "1"]);
  });

  it("drops a stale line when the new target has none", () => {
    const url = buildDiffDeepLink(PATH, new URLSearchParams("tab=diff&file=a.ts&line=5"), "b.ts");
    const sp = new URL(url, "http://h").searchParams;
    expect(sp.get("file")).toBe("b.ts");
    expect(sp.has("line")).toBe(false);
  });
});

describe("parseDiffDeepLink", () => {
  it("reads file and a positive integer line; anything else is line null; no file is no target", () => {
    expect(parseDiffDeepLink(new URLSearchParams("file=a.ts&line=7"))).toEqual({ file: "a.ts", line: 7 });
    for (const bad of ["0", "-3", "abc", "1.5", ""]) {
      expect(parseDiffDeepLink(new URLSearchParams({ file: "a.ts", line: bad }))).toEqual({ file: "a.ts", line: null });
    }
    expect(parseDiffDeepLink(new URLSearchParams("line=7"))).toBeNull();
  });
});

describe("tabSwitchSearch", () => {
  it("removes file and line (so a tab switch does not re-trigger the deep link) but keeps other params", () => {
    const sp = new URLSearchParams(tabSwitchSearch(new URLSearchParams("tab=diff&file=a.ts&line=3&x=1"), "overview"));
    expect(sp.get("tab")).toBe("overview");
    expect(sp.has("file")).toBe(false);
    expect(sp.has("line")).toBe(false);
    expect(sp.get("x")).toBe("1");
  });
});
