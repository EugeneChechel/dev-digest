/* Conventions in the app shell (SPEC-20 AC-1, AC-2): nav entry next to Skills, link to the repo page,
   active on its route and no `g` shortcut. */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import React from "react";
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

describe("Conventions nav", () => {
  it("sits right after Skills in SKILLS LAB, links to the active repo's conventions page and has no `g` key", () => {
    const lab = NAV.find((g) => g.items.some((i) => i.key === "skills"))!;
    const keys = lab.items.map((i) => i.key);
    // placed next to Skills
    expect(keys.indexOf("conventions")).toBe(keys.indexOf("skills") + 1);
    const item = lab.items.find((i) => i.key === "conventions")!;
    expect(item.href).toBe("/repos/:repoId/conventions");
    // the shortcut space is not extended (SPEC-20 NG-4)
    expect((item as { gKey?: string }).gKey).toBeUndefined();
  });

  it("is the active item on its page and on nothing else's, and no `g` chord opens it", () => {
    // the route lights the nav entry up
    expect(activeKeyFor("/repos/r1/conventions")).toBe("conventions");
    expect(activeKeyFor("/skills")).not.toBe("conventions");
    push.mockClear();
    render(<Host />);
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "c" });
    // `g c` must not navigate to the conventions page
    expect(push).not.toHaveBeenCalledWith("/repos/r1/conventions");
  });
});
