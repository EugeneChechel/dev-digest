// Covers:
//   - NFR-6: while the dashboard loads, the page shows a status named "Loading…" with aria-busy="true"
//   - NFR-6: once the data arrives the loading status is gone
// The API boundary is a routed fetch mock; next/navigation is the router boundary.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { mockApi, renderEval } from "@/test/eval-harness";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/eval",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

import { EvalDashboardView } from "./EvalDashboardView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EvalDashboardView loading state (NFR-6)", () => {
  it("announces loading until the dashboard arrives, then removes it", async () => {
    mockApi({ "GET /eval/dashboard": { body: { agents: [], recent_runs: [] } } });
    renderEval(<EvalDashboardView />);

    // before the request settles the page is a busy status region with an accessible name
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveAttribute("aria-busy", "true");

    // the loaded view replaces it
    await waitFor(() => expect(screen.queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument());
  });
});
