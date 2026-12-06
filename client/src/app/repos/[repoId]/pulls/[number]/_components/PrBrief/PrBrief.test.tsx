import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import { renderBrief } from "@/test/brief-harness";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/repos/r1/pulls/482",
  useSearchParams: () => new URLSearchParams("tab=overview"),
}));
vi.mock("./_components/IntentCard", () => ({ IntentCard: () => <div data-testid="intent" /> }));
vi.mock("./_components/BlastRadiusCard", () => ({ BlastRadiusCard: () => <div data-testid="blast" /> }));

import { PrBrief } from "./PrBrief";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PrBrief layout", () => {
  it("places the brief block above the INTENT and Blast radius cards, which stay side by side (S18 AC-1)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ brief: null }), { status: 200, headers: { "content-type": "application/json" } })),
    );
    renderBrief(<PrBrief prId="pr-1" repoId="r1" repoFullName="acme/api" baseRef="main" />);

    const brief = await screen.findByRole("button", { name: "Generate brief" });
    const intent = screen.getByTestId("intent");
    const blast = screen.getByTestId("blast");
    expect(brief.compareDocumentPosition(intent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(brief.compareDocumentPosition(blast) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(intent.parentElement).toBe(blast.parentElement);
  });
});
