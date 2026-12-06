/* Onboarding Tour page — states the first suite left out (SPEC-16 AC-7, AC-20, CR-8).
   Same boundary as OnboardingTourView.test.tsx: fetch is mocked, AppShell is a stand-in. */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import { mockApi, renderTour, REPO, responseFixture, tourFixture } from "@/test/onboarding-harness";
import { OnboardingTourView } from "./OnboardingTourView";

vi.mock("next/navigation", () => ({
  usePathname: () => "/repos/r1/tour",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/mermaid-diagram", () => ({ MermaidDiagram: () => null }));

const GET = "GET /repos/r1/onboarding";
const routes = (settings: unknown = { feature_models: {} }) => ({
  "GET /repos": { body: [REPO] },
  "GET /settings": { body: settings },
  "GET /repos/r1/index-state": { body: { status: "full", filesIndexed: 5, filesSkipped: 0, lastIndexedSha: "a", updatedAt: "x" } },
});

describe("OnboardingTourView — more states", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("while the tour loads, five placeholder cards are shown (AC-7)", async () => {
    mockApi({ ...routes(), [GET]: { body: responseFixture() } });
    const { container } = renderTour(<OnboardingTourView repoId="r1" />);
    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    expect(busy!.children).toHaveLength(5);
    expect(await screen.findByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("a failed generation with no stored tour shows the empty state plus a banner naming the reason (AC-20)", async () => {
    mockApi({
      ...routes(),
      [GET]: { body: responseFixture({ generation: { state: "failed", started_at: "x", reasons: ["model_failed"] } }) },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Generation failed")).toBeInTheDocument();
    expect(within(alert).getByText("The model call failed.")).toBeInTheDocument();
    expect(screen.getByText("No onboarding tour yet")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  });

  it("the failed banner names the provider configured now, not the one stored in the kept tour (CR-8)", async () => {
    mockApi({
      ...routes({ feature_models: { onboarding: { provider: "anthropic", model: "claude-x" } } }),
      [GET]: {
        body: responseFixture({
          tour: tourFixture({ provider: "openrouter" }),
          generation: { state: "failed", started_at: "x", reasons: ["no_api_key"] },
        }),
      },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("No API key for anthropic.")).toBeInTheDocument();
    expect(within(alert).queryByText(/openrouter/)).not.toBeInTheDocument();
  });
});
