// Covers:
//   - AC-16: the agent editor offers an Evals tab after Skills
//   - AC-16: /agents/:id?tab=evals opens the Evals tab; an unknown ?tab= falls back to Config
//   - AC-16: choosing the Evals tab writes ?tab=evals to the URL
// The API boundary is a routed fetch mock; next/navigation is the router boundary; the app chrome
// (AppShell) is replaced by a pass-through because it is not under test here.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { mockApi, NOW, renderEval } from "@/test/eval-harness";
import { ToastProvider } from "@/lib/toast";

const replace = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace, back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/agents/ag1",
  useSearchParams: () => new URLSearchParams(query),
  useParams: () => ({ id: "ag1" }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import AgentEditorPage from "./page";

const AGENT = {
  id: "ag1",
  name: "Security Reviewer",
  description: "d",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "p",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  replace.mockReset();
  mockApi({
    "GET /agents": { body: [AGENT] },
    "GET /agents/ag1": { body: AGENT },
    "GET /agents/ag1/eval-cases": { body: { dataset_version: 1, cases: [] } },
    "GET /agents/ag1/eval-runs": { body: [] },
    "GET /eval/dashboard": { body: { agents: [], recent_runs: [] } },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = () =>
  renderEval(
    <ToastProvider>
      <AgentEditorPage />
    </ToastProvider>,
  );

describe("Agent editor Evals tab (AC-16)", () => {
  it("opens the Evals tab from ?tab=evals and lists it after Skills", async () => {
    query = "tab=evals";
    page();
    // the Evals tab content is shown
    expect(await screen.findByText("No eval cases yet")).toBeInTheDocument();
    const tabs = ["Config", "Skills", "Evals"].map((n) => screen.getByRole("button", { name: n }));
    // the tab buttons follow each other in the DOM order Config, Skills, Evals
    expect(tabs[0]!.compareDocumentPosition(tabs[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tabs[1]!.compareDocumentPosition(tabs[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("falls back to Config for an unknown tab and writes ?tab=evals when Evals is chosen", async () => {
    query = "tab=bogus";
    page();
    const evals = await screen.findByRole("button", { name: "Evals" });
    // Config is shown, so the Evals content is not
    expect(screen.queryByText("No eval cases yet")).not.toBeInTheDocument();
    fireEvent.click(evals);
    // the choice goes to the URL so the tab can be linked
    expect(replace).toHaveBeenCalledWith(expect.stringContaining("tab=evals"));
  });
});
