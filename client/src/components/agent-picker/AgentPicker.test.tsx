/* AgentPicker — the agent choice (SPEC-24 AC-3…AC-11). Fetch is the mocked boundary; the router is a
   framework stub. fireEvent: user-event is not installed in client/. */
// Covers:
//   - S24 AC-3 / AC-4 / AC-7: default ticks = first 10 enabled agents; disabled agent labelled and unticked; "no estimate yet"
//   - S24 AC-5 / AC-6: "Select all" ticks the enabled agents (max 10); "Clear" replaces it while they are ticked
//   - S24 AC-8 / AC-9: estimate total (longest duration · sum of costs), fan-out hint, agents not fully included
//   - S24 AC-10 / AC-11: run button labels; disabled with nothing ticked, more than 10, no PR, or a request pending
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import { mockApi } from "@/test/blast-harness";
import runs from "../../../messages/en/runs.json";
import common from "../../../messages/en/common.json";
import { AgentPicker } from "./AgentPicker";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const agent = (id: string, over: Partial<Agent> = {}): Agent =>
  ({
    id,
    name: id,
    description: "",
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "s",
    enabled: true,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    ...over,
  }) as Agent;

const est = (agent_id: string, duration_ms: number | null, cost_usd: number | null): AgentRunEstimate => ({
  agent_id,
  duration_ms,
  cost_usd,
  runs_used: duration_ms == null && cost_usd == null ? 0 : 3,
});

function renderPicker(props: Partial<React.ComponentProps<typeof AgentPicker>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ runs, common }}>
        <AgentPicker variant="popover" repoId="r1" prId="pr1" prNumber={482} {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const twelve = () => [
  agent("Dormant", { enabled: false }),
  ...Array.from({ length: 11 }, (_, i) => agent(`E${String(i + 1).padStart(2, "0")}`)),
];
const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`^${name}\\b`) }) as HTMLInputElement;
const ticked = () => screen.getAllByRole("checkbox").filter((c) => (c as HTMLInputElement).checked).length;

describe("AgentPicker — selection", () => {
  it("S24 AC-3 / AC-4 / AC-7: starts with the first 10 enabled agents ticked, labels a disabled one, says 'no estimate yet'", async () => {
    mockApi({ "GET /agents": { body: twelve() }, "GET /agents/run-estimates": { body: [] }, "GET /pulls/pr1/runs/active": { body: [] } });
    renderPicker();
    await screen.findByRole("checkbox", { name: /^E01/ });

    // the first 10 enabled agents in list order are ticked; the 11th enabled one is not
    expect([ticked(), box("E10").checked, box("E11").checked]).toEqual([10, true, false]);
    // the disabled agent is labelled and stays unticked
    expect(screen.getByText("disabled")).toBeInTheDocument();
    expect(box("Dormant").checked).toBe(false);
    // an agent without an estimate says so
    expect(screen.getAllByText("no estimate yet")).toHaveLength(12);
    // two or more ticked agents give the multi-agent button with their count
    expect(screen.getByRole("button", { name: "Run multi-agent review (10)" })).toBeEnabled();
  });

  it("S24 AC-5 / AC-6 / AC-11: Select all re-ticks the enabled agents, Clear unticks all and disables Run, more than 10 disables Run", async () => {
    mockApi({ "GET /agents": { body: twelve() }, "GET /agents/run-estimates": { body: [] }, "GET /pulls/pr1/runs/active": { body: [] } });
    renderPicker();
    await screen.findByRole("checkbox", { name: /^E01/ });

    fireEvent.click(box("E01"));
    // while the ticks differ from what Select all ticks, the link reads "Select all"
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    // Select all ticks the enabled agents again, capped at 10
    expect(ticked()).toBe(10);
    // while the ticks equal that set, "Clear" takes its place
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    // Clear unticks every agent
    expect(ticked()).toBe(0);
    // with nothing ticked the run button is disabled and asks for an agent
    expect(screen.getByRole("button", { name: "Select an agent" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(box("E11"));
    // 11 ticked agents exceed the limit: a warning shows and Run is disabled
    expect(screen.getByText("At most 10 agents can run at once.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run multi-agent review (11)" })).toBeDisabled();
  });
});

describe("AgentPicker — estimates and run button", () => {
  it("S24 AC-8 / AC-9: total is the longest duration and summed cost, with fan-out hint and the count of agents not fully included", async () => {
    mockApi({
      "GET /agents": { body: [agent("A"), agent("B"), agent("C")] },
      "GET /agents/run-estimates": { body: [est("A", 12000, 0.05), est("B", 30000, null), est("C", null, null)] },
      "GET /pulls/pr1/runs/active": { body: [] },
    });
    renderPicker();
    await screen.findByText("12.0s · $0.050");

    // all three ticked: longest known duration, summed known costs, parallel hint, source hint
    expect(screen.getByText(/≈ 30\.0s · \$0\.050/)).toBeInTheDocument();
    expect(screen.getByText(/parallel fan-out/)).toBeInTheDocument();
    expect(screen.getByText(/from past runs/)).toBeInTheDocument();
    // B has no cost and C has nothing: two agents are not fully included
    expect(screen.getByText(/2 agents not fully included/)).toBeInTheDocument();

    fireEvent.click(box("B"));
    fireEvent.click(box("C"));
    // one ticked agent: the total has no fan-out hint, and A is fully included
    expect(screen.queryByText(/parallel fan-out/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not fully included/)).not.toBeInTheDocument();
  });

  it("S24 AC-10 / AC-11: one-agent labels per variant, disabled without a PR and while the request is pending, posts the ticked ids", async () => {
    const api = mockApi({
      "GET /agents": { body: [agent("Solo")] },
      "GET /agents/run-estimates": { body: [] },
      "GET /pulls/pr1/runs/active": { body: [] },
    });
    // the start request never answers, so the mutation stays pending
    const answering = globalThis.fetch;
    const posts: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(`${init.body}`);
        return new Promise<Response>(() => {});
      }
      return answering(input, init);
    });
    const { unmount } = renderPicker({ variant: "page", prId: null, prNumber: null });
    await screen.findByRole("checkbox", { name: /^Solo/ });
    // the Configure run page says "Run 1 agent", and no PR chosen disables it
    expect(screen.getByRole("button", { name: "Run 1 agent" })).toBeDisabled();
    unmount();

    renderPicker({ variant: "popover" });
    const run = await screen.findByRole("button", { name: "Run Solo" });
    // in the agent picker the label names the agent
    expect(run).toBeEnabled();
    fireEvent.click(run);
    // a pending start request disables the button, so it cannot start twice
    await waitFor(() => expect(screen.getByRole("button", { name: /Run Solo/ })).toBeDisabled());
    // exactly one start request, carrying the ticked agent ids
    expect(posts).toEqual([JSON.stringify({ agentIds: ["Solo"] })]);
    expect(api.count("GET", "/agents")).toBeGreaterThan(0);
  });
});
