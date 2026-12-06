/* Onboarding Tour in the app shell (SPEC-16 AC-1…AC-4): nav order, `g o`, active item. */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/" }));
vi.mock("../../lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));

function Host() {
  useGlobalShortcuts({ onOpenPalette: () => {}, onOpenHelp: () => {} });
  return null;
}

describe("Onboarding Tour nav", () => {
  it("sits right after Pull Requests in WORKSPACE and links to the repo tour page (AC-1)", () => {
    const keys = NAV.find((g) => g.section === "WORKSPACE")!.items.map((i) => i.key);
    expect(keys.indexOf("onboarding-tour")).toBe(keys.indexOf("pulls") + 1);
    expect(NAV.flatMap((g) => g.items).find((i) => i.key === "onboarding-tour")?.href).toBe("/repos/:repoId/tour");
  });

  it("`g` then `o` opens the tour page of the active repo (AC-2)", () => {
    push.mockClear();
    render(<Host />);
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "o" });
    expect(push).toHaveBeenCalledWith("/repos/r1/tour");
  });

  it("is active on the tour page, and NOT on the add-repo page /onboarding (AC-3, AC-4)", () => {
    expect(activeKeyFor("/repos/r1/tour")).toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/pulls")).toBe("pulls");
  });
});
