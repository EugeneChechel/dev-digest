/* Onboarding Tour page (SPEC-16): states, header, banners, recovery action, sections, copy.
   The fetch boundary is mocked; AppShell and the mermaid renderer are replaced by thin stand-ins. */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { mockApi, renderTour, REPO, responseFixture, tourFixture } from "@/test/onboarding-harness";
import { OnboardingTourView } from "./OnboardingTourView";

vi.mock("next/navigation", () => ({
  usePathname: () => "/repos/r1/tour",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/mermaid-diagram", () => ({
  MermaidDiagram: ({ chart }: { chart: string }) => <div>diagram:{chart.split("\n")[0]}</div>,
}));

const GET = "GET /repos/r1/onboarding";
const POST = "POST /repos/r1/onboarding";
const settings = (model?: string) => ({
  body: { feature_models: model ? { onboarding: { provider: "openrouter", model } } : {} },
});
const baseRoutes = () => ({
  "GET /repos": { body: [REPO] },
  "GET /settings": settings(),
  "GET /repos/r1/index-state": { body: { status: "full", filesIndexed: 5, filesSkipped: 0, lastIndexedSha: "a", updatedAt: "x" } },
});

describe("OnboardingTourView — page states", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("no repo selected (`_`): prompts to pick a repo and sends no onboarding request (AC-5)", async () => {
    const api = mockApi(baseRoutes());
    renderTour(<OnboardingTourView repoId="_" />);
    expect(await screen.findByText("Pick a repository")).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.includes("/onboarding"))).toBe(false);
  });

  it("404 shows 'Repo not found' with a link to the repo list (AC-9)", async () => {
    mockApi({ ...baseRoutes() }); // GET /repos/r1/onboarding is unrouted → 404
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Repo not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the repository list" })).toHaveAttribute("href", "/");
  });

  it("a failed load shows the error with Retry that refetches (AC-8)", async () => {
    let n = 0;
    const api = mockApi({
      ...baseRoutes(),
      [GET]: () => (++n === 1 ? { status: 500, body: { error: { code: "x", message: "boom" } } } : { body: responseFixture() }),
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Couldn’t load the onboarding tour")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
    expect(api.count("GET", "/repos/r1/onboarding")).toBe(2);
  });

  it("empty state: Generate posts once, shows the generating banner and disables the button; names the override model (AC-10, AC-11, AC-13, AC-14)", async () => {
    let state: "idle" | "generating" = "idle";
    const api = mockApi({
      ...baseRoutes(),
      "GET /settings": settings("x/y"),
      [GET]: () => ({ body: responseFixture({ generation: { state, started_at: state === "idle" ? null : "2026-12-05T10:00:00Z", reasons: [] } }) }),
      [POST]: () => {
        state = "generating";
        return { status: 202, body: { generation: { state: "generating", started_at: "2026-12-05T10:00:00Z", reasons: [] } } };
      },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Uses one model call (x/y)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate onboarding tour" }));
    expect(await screen.findByText("Generating the onboarding tour…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate onboarding tour" })).toBeDisabled());
    expect(api.count("POST", "/repos/r1/onboarding")).toBe(1);
  });

  it("empty state without an override names the default feature model (AC-11)", async () => {
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture() } });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Uses one model call (deepseek/deepseek-v4-flash)")).toBeInTheDocument();
  });

  // S-20 / A-17: when the settings request fails the default model must still be shown.
  it("empty state still names the default model when settings fail to load (A-17)", async () => {
    mockApi({
      ...baseRoutes(),
      "GET /settings": { status: 500, body: { error: { code: "x", message: "boom" } } },
      [GET]: { body: responseFixture() },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    await screen.findByRole("button", { name: "Generate onboarding tour" });
    expect(await screen.findByText("Uses one model call (deepseek/deepseek-v4-flash)")).toBeInTheDocument();
  });

  it("empty state with a non-full index warns with Resync; Resync posts and says 'Resync started' (AC-12, AC-24)", async () => {
    const api = mockApi({
      ...baseRoutes(),
      "GET /repos/r1/index-state": { body: { status: "degraded", filesIndexed: 0, filesSkipped: 0, lastIndexedSha: "", updatedAt: "x" } },
      [GET]: { body: responseFixture() },
      "POST /repos/r1/resync": { status: 202, body: { status: "queued" } },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Resync index" }));
    expect(await screen.findByText("Resync started")).toBeInTheDocument();
    expect(api.count("POST", "/repos/r1/resync")).toBe(1);
  });

  it("empty state for a repo with no supported language warns without Resync (AC-63)", async () => {
    mockApi({
      ...baseRoutes(),
      "GET /repos/r1/index-state": { body: { status: "partial", reason: "no_files", filesIndexed: 0, filesSkipped: 0, lastIndexedSha: "a", updatedAt: "x" } },
      [GET]: { body: responseFixture() },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText(/language is not supported/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync index" })).not.toBeInTheDocument();
  });
});

describe("OnboardingTourView — stored tour", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows header, cost line, five sections in order, GitHub links at the indexed SHA, no Share link (AC-26…AC-28, AC-35, AC-36, AC-42, AC-47)", async () => {
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour: tourFixture() }) } });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Onboarding for acme/payments-api" })).toBeInTheDocument();
    expect(screen.getByText(/5 of 9 source files · index at abc1234/)).toBeInTheDocument();
    expect(screen.getByText(/^1 model call · \$0\.002\d* · deepseek\/deepseek-v4-flash$/)).toBeInTheDocument();
    expect(screen.getByText("Full")).toBeInTheDocument();

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Architecture overview", "Critical paths", "How to run locally", "Guided reading path", "First tasks"]);

    const open = screen.getByRole("link", { name: "Open src/api.ts" });
    expect(open).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/abc1234def5678/src/api.ts");
    expect(open).toHaveAttribute("target", "_blank");
    expect(screen.getByText("Serves the public API")).toBeInTheDocument();
    expect(screen.getByText("Ranked by import graph only")).toBeInTheDocument();
    expect(screen.queryByText(/share/i)).not.toBeInTheDocument();
  });

  it("narrative renders without raw HTML; components and connections are listed as text (AC-37, AC-39)", async () => {
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour: tourFixture() }) } });
    renderTour(<OnboardingTourView repoId="r1" />);
    await screen.findByText("core");
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByText("db")).toBeInTheDocument();
    expect(screen.getByText("src → db")).toBeInTheDocument();
  });

  it("skeleton with several reasons: every reason text, ONE recovery action (the first in table order), tasks need a model call (AC-22, AC-23, AC-29, AC-51)", async () => {
    const tour = tourFixture(
      { status: "skeleton", reasons: ["index_bounded", "no_api_key"], llm_calls: 0, cost_usd: null },
      { first_tasks: [], critical_paths: [], guided_reading: [] },
    );
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour }) } });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Skeleton")).toBeInTheDocument();
    expect(screen.getByText("0 model calls")).toBeInTheDocument();
    expect(screen.getByText("No API key for openrouter.")).toBeInTheDocument();
    expect(screen.getByText("Based on 5 of 9 source files.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a key in Settings → API Keys" })).toHaveAttribute("href", "/settings/api-keys");
    expect(screen.queryByRole("button", { name: "Resync index" })).not.toBeInTheDocument();
    expect(screen.getByText("First tasks need a model call")).toBeInTheDocument();
  });

  it("price unknown shows 'cost unknown'; truncated facts are announced (AC-30, AC-31)", async () => {
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour: tourFixture({ cost_usd: null, truncated: true }) }) } });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("1 model call · cost unknown · deepseek/deepseek-v4-flash")).toBeInTheDocument();
    expect(screen.getByText("Some facts were left out to fit the prompt budget")).toBeInTheDocument();
  });

  it("a stale tour shows the Out-of-date banner with Regenerate; Regenerate posts (AC-13, AC-21)", async () => {
    const api = mockApi({
      ...baseRoutes(),
      [GET]: { body: responseFixture({ tour: tourFixture(), stale: true, stale_reasons: ["index_moved"], index_sha: "fff9999aaaa" }) },
      [POST]: { status: 202, body: { generation: { state: "generating", started_at: "2026-12-05T10:00:00Z", reasons: [] } } },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Out of date: index moved to fff9999")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate onboarding tour" }));
    await waitFor(() => expect(api.count("POST", "/repos/r1/onboarding")).toBe(1));
  });

  it("a failed regeneration keeps the stored tour and shows the reason with Retry (AC-19)", async () => {
    mockApi({
      ...baseRoutes(),
      [GET]: { body: responseFixture({ tour: tourFixture(), generation: { state: "failed", started_at: "x", reasons: ["generation_timeout"] } }) },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Generation took longer than 120 s.")).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Architecture overview" })).toBeInTheDocument();
  });

  it("an unreadable index shows the reason with Retry and no Resync (AC-64)", async () => {
    mockApi({
      ...baseRoutes(),
      [GET]: { body: responseFixture({ tour: tourFixture(), generation: { state: "failed", started_at: "x", reasons: ["index_unreadable"] } }) },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Couldn’t read the repo index. Try again.")).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: /Resync/ })).toBeNull();
  });

  it("while generating, the previous tour stays under the banner and Regenerate is disabled (AC-14, AC-15)", async () => {
    mockApi({
      ...baseRoutes(),
      [GET]: { body: responseFixture({ tour: tourFixture(), generation: { state: "generating", started_at: "x", reasons: [] } }) },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByText("Generating the onboarding tour…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate onboarding tour" })).toBeDisabled();
    expect(screen.getByRole("heading", { level: 2, name: "Critical paths" })).toBeInTheDocument();
  });

  it("section headings are buttons with aria-expanded, expanded on load, toggling collapses (AC-56, AC-57)", async () => {
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour: tourFixture() }) } });
    renderTour(<OnboardingTourView repoId="r1" />);
    const btn = await screen.findByRole("button", { name: "Critical paths" });
    expect(btn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.getAllByRole("navigation", { name: "On this page" })[0]).toBeInTheDocument();
  });

  it("copy buttons write Markdown / the exact command and show Copied or Couldn’t copy (AC-32…AC-34, AC-44, AC-59)", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("blocked"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mockApi({ ...baseRoutes(), [GET]: { body: responseFixture({ tour: tourFixture() }) } });
    renderTour(<OnboardingTourView repoId="r1" />);

    const md = await screen.findByRole("button", { name: "Copy as Markdown" });
    await waitFor(() => expect(md).toBeEnabled());
    fireEvent.click(md);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]![0])).toMatch(/^# Onboarding for acme\/payments-api/);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy command 2" }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith("pnpm run dev"));

    // third write is rejected by the browser
    fireEvent.click(screen.getByRole("button", { name: "Copy command 1" }));
    expect(await screen.findByRole("button", { name: "Couldn’t copy" })).toBeInTheDocument();
  });

  it("while the repo list is not loaded the header has no repo name, there are no Open links and Copy as Markdown is disabled (S-8)", async () => {
    mockApi({
      "GET /repos": { status: 500, body: { error: { code: "x", message: "boom" } } },
      "GET /settings": settings(),
      [GET]: { body: responseFixture({ tour: tourFixture() }) },
    });
    renderTour(<OnboardingTourView repoId="r1" />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/^Onboarding for$/);
    expect(screen.queryByRole("link", { name: /^Open / })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy as Markdown" })).toBeDisabled();
  });
});
