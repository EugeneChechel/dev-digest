/* Configure run page (SPEC-24). Fetch is the mocked boundary; AppShell and AgentPicker are stand-ins.
   Covers: with no PR chosen, the page lists the repo's recent multi-agent runs (with their PR) linking to
   their result pages, so past runs stay reachable after navigating back. */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MultiAgentRunSummary, PrMeta } from "@devdigest/shared";
import { mockApi } from "@/test/blast-harness";
import runs from "../../../../../../../messages/en/runs.json";
import common from "../../../../../../../messages/en/common.json";
import { ConfigureRunView } from "./ConfigureRunView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/agent-picker", () => ({ AgentPicker: () => <div>picker</div> }));

const PR = { id: "pr1", number: 482, title: "Add rate limiting", status: "needs_review" } as PrMeta;
const SUMMARY: MultiAgentRunSummary = {
  id: "m1",
  ran_at: "2026-12-17T10:00:00.000Z",
  status: "done",
  agent_names: ["Alpha", "Beta"],
  total_duration_ms: 4000,
  total_cost_usd: 0.02,
  pr_number: 482,
  pr_title: "Add rate limiting",
};

function renderView(repoRuns: MultiAgentRunSummary[]) {
  const api = mockApi({
    "GET /repos/r1/pulls": { body: [PR] },
    "GET /agents": { body: [] },
    "GET /repos/r1/multi-agent-runs": { body: repoRuns },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ runs, common }} timeZone="UTC">
        <ConfigureRunView repoId="r1" prParam={null} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

describe("ConfigureRunView — recent runs without a chosen PR", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists the repo's recent multi-agent runs with their PR, each linking to its result page", async () => {
    renderView([SUMMARY]);
    const link = await screen.findByRole("link", { name: /#482 Add rate limiting/ });
    // the row opens the run's result page
    expect(link.getAttribute("href")).toBe("/repos/r1/multi-agent/m1");
    // the row names the agent count
    expect(link.textContent).toContain("2 agents");
  });

  it("says so when the repo has no multi-agent runs yet", async () => {
    renderView([]);
    // an empty repo history shows its empty message instead of a list
    expect(await screen.findByText("No multi-agent runs in this repo yet.")).toBeTruthy();
  });
});
