// Covers:
//   - NFR-4: the sidebar lists "CI Runs" once, linking to /ci-runs, and it is active on /ci-runs only
//   - NFR-4: the neighbouring agent and skills pages keep their own active entries
// Tests the nav config and the active-key rule the sidebar uses (the vendored sidebar is not re-tested).
import { describe, it, expect } from "vitest";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("CI Runs nav", () => {
  it("NFR-4 lists CI Runs once and links to /ci-runs", () => {
    const items = NAV.flatMap((g) => g.items).filter((i) => i.key === "ci-runs");
    // exactly one entry with the user-facing name and the route
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ label: "CI Runs", href: "/ci-runs" });
  });

  it("NFR-4 marks it active on /ci-runs and leaves neighbouring pages alone", () => {
    // the page lights the entry up
    expect(activeKeyFor("/ci-runs")).toBe("ci-runs");
    // agent pages (including the CI tab) stay under Agents
    expect(activeKeyFor("/agents/ag1")).toBe("agents");
    expect(activeKeyFor("/skills")).toBe("skills");
  });
});
