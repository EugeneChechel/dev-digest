// Covers:
//   - AC-40: the sidebar has "Eval Dashboard" in SKILLS LAB, linking to /eval
//   - AC-40: the entry is the active one on /eval and on no other agent or skills page
// Tests the nav config and the active-key rule the sidebar uses (the vendored sidebar is not re-tested).
import { describe, it, expect } from "vitest";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("Eval Dashboard nav", () => {
  it("is listed in SKILLS LAB after Conventions and links to /eval", () => {
    const lab = NAV.find((g) => g.section === "SKILLS LAB")!;
    const keys = lab.items.map((i) => i.key);
    const item = lab.items.find((i) => i.key === "eval")!;
    // the entry exists with the user-facing name and the dashboard route
    expect(item.label).toBe("Eval Dashboard");
    expect(item.href).toBe("/eval");
    // it comes after the other SKILLS LAB entries
    expect(keys.indexOf("eval")).toBeGreaterThan(keys.indexOf("conventions"));
    // and it exists once
    expect(keys.filter((k) => k === "eval")).toHaveLength(1);
  });

  it("is marked active on /eval and not on neighbouring pages", () => {
    // the dashboard route lights the entry up
    expect(activeKeyFor("/eval")).toBe("eval");
    // the agent editor Evals tab belongs to Agents, not to the dashboard entry
    expect(activeKeyFor("/agents/ag1")).toBe("agents");
    expect(activeKeyFor("/skills")).toBe("skills");
  });
});
