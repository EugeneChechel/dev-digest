/* Multi-Agent Review result page (SPEC-24). Fetch is the mocked boundary, next/navigation a small
   URL store (router.replace updates useSearchParams), AppShell a stand-in, EventSource a no-op.
   fireEvent: user-event is not installed in client/. */
// Covers:
//   - S24 AC-44 / AC-46 / EC-7: Columns view offers "View trace" in every status; it opens the sidebar of exactly that run, titled with agent and PR number
//   - S24 AC-45 / AC-54: Tabs + detail offers "View trace" in every status; closing returns to the same view and agent
//   - S24 AC-28 / AC-76: view, agent and trace are restored from the URL; unknown values fall back to Columns, first agent, closed sidebar
//   - S24 AC-36 / AC-37: Cancel cancels that run only; "Cancel all" appears with two running runs and cancels all of them
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentColumn, MultiAgentRun } from "@devdigest/shared";
import { mockApi } from "@/test/blast-harness";
import { RepoProvider } from "@/lib/repo-context";
import { ToastProvider } from "@/lib/toast";
import runs from "../../../../../../../../messages/en/runs.json";
import common from "../../../../../../../../messages/en/common.json";
import shell from "../../../../../../../../messages/en/shell.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { MultiAgentRunView } from "./MultiAgentRunView";

const nav = vi.hoisted(() => ({
  search: "",
  listeners: new Set<() => void>(),
  replaced: [] as string[],
  router: { replace: (_u: string) => {}, push: (_u: string) => {} },
}));
nav.router.replace = (url: string) => {
  nav.replaced.push(url);
  nav.search = url.includes("?") ? url.split("?")[1]! : "";
  nav.listeners.forEach((l) => l());
};
vi.mock("next/navigation", async () => {
  const React = await import("react");
  const subscribe = (l: () => void) => {
    nav.listeners.add(l);
    return () => nav.listeners.delete(l);
  };
  return {
    usePathname: () => "/repos/r1/multi-agent/m1",
    useRouter: () => nav.router,
    useSearchParams: () => new URLSearchParams(React.useSyncExternalStore(subscribe, () => nav.search, () => nav.search)),
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

class QuietEventSource {
  onmessage = null;
  onerror = null;
  addEventListener() {}
  close() {}
}

const col = (run_id: string, agent_name: string, status: AgentColumn["status"], over: Partial<AgentColumn> = {}): AgentColumn => ({
  run_id,
  agent_id: `agent-${run_id}`,
  agent_name,
  provider: "openai",
  model: "gpt-4.1",
  status,
  verdict: null,
  score: null,
  summary: null,
  duration_ms: status === "running" ? null : 2000,
  cost_usd: status === "running" ? null : 0.01,
  error: status === "failed" ? "provider 429" : null,
  findings: [],
  ...over,
});

const run = (columns: AgentColumn[]): MultiAgentRun => ({
  id: "m1",
  pr_id: "pr1",
  pr_number: 482,
  ran_at: "2026-01-15T09:59:00Z",
  status: columns.some((c) => c.status === "running") ? "running" : "done",
  head_sha: "a1b2c3d4e5",
  stale: false,
  cost_incomplete: false,
  agent_count: columns.length,
  total_duration_ms: 2000,
  total_cost_usd: 0.03,
  columns,
  conflicts: [],
});

const ALL = [col("run-run", "Runner", "running"), col("run-ok", "Done Agent", "done"), col("run-bad", "Failed Agent", "failed"), col("run-x", "Cancelled Agent", "cancelled")];
const TRACE = {
  config: { agent: "x", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, cost_usd: 0, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "s", skills: null, memory: null, specs: null, user: "u" },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

function setup(columns: AgentColumn[], search = "") {
  nav.search = search;
  nav.replaced = [];
  const api = mockApi({
    "GET /repos": { body: [{ id: "r1", workspace_id: "w", owner: "acme", name: "payments-api", full_name: "acme/payments-api", default_branch: "main", clone_path: null, last_polled_at: null, created_by: null }] },
    "GET /multi-agent-runs/m1": { body: run(columns) },
    "GET /pulls/pr1": { body: { number: 482, title: "Add rate limiting" } },
    "POST /runs/run-run/cancel": { body: { ok: true } },
    "POST /runs/run-two/cancel": { body: { ok: true } },
    ...Object.fromEntries(columns.map((c) => [`GET /runs/${c.run_id}/trace`, { body: TRACE }])),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" now={new Date("2026-01-15T10:00:00Z")} timeZone="UTC" messages={{ runs, common, shell, prReview }}>
        <RepoProvider>
          <ToastProvider>
            <MultiAgentRunView repoId="r1" runId="m1" />
          </ToastProvider>
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

beforeEach(() => {
  vi.stubGlobal("EventSource", QuietEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MultiAgentRunView — trace sidebar", () => {
  it("S24 AC-44 / AC-46 / EC-7: Columns shows View trace in all four statuses; clicking one opens only that run's trace, titled with agent and PR", async () => {
    const api = setup(ALL);
    await screen.findByRole("region", { name: "Failed Agent" });

    // every status has a View trace entry
    expect(screen.getAllByRole("button", { name: /^View trace/ })).toHaveLength(4);
    fireEvent.click(within(screen.getByRole("region", { name: "Failed Agent" })).getByRole("button", { name: /View trace/ }));

    // the sidebar is titled with the agent and the PR number
    expect(await screen.findByText("Agent run · Failed Agent")).toBeInTheDocument();
    expect(screen.getByText(/PR #482/)).toBeInTheDocument();
    // the URL holds exactly that run
    expect(nav.search).toBe("trace=run-bad");
    // only that agent's trace was requested
    expect(api.calls.filter((c) => c.path.endsWith("/trace")).map((c) => c.path)).toEqual(["/runs/run-bad/trace"]);

    fireEvent.click(within(screen.getByRole("region", { name: "Done Agent" })).getByRole("button", { name: /View trace/ }));
    // opening another agent's trace shows that run only
    expect(await screen.findByText("Agent run · Done Agent")).toBeInTheDocument();
    expect(screen.queryByText("Agent run · Failed Agent")).not.toBeInTheDocument();
  });

  it("S24 AC-45 / AC-54: Tabs + detail offers View trace per agent; closing the sidebar keeps the view and the agent tab", async () => {
    setup(ALL, "view=tabs&agent=run-bad");
    const detailTrace = await screen.findByRole("button", { name: /^View trace Failed Agent/ });

    fireEvent.click(detailTrace);
    expect(await screen.findByText("Agent run · Failed Agent")).toBeInTheDocument();
    // the sidebar is added to the URL without losing view and agent
    expect(new URLSearchParams(nav.search).toString()).toBe("view=tabs&agent=run-bad&trace=run-bad");

    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    // after closing, the URL is back to the same view and agent tab
    expect(nav.search).toBe("view=tabs&agent=run-bad");
    expect(screen.queryByText("Agent run · Failed Agent")).not.toBeInTheDocument();
    // and the Tabs + detail view still shows that agent
    expect(screen.getByRole("button", { name: /^View trace Failed Agent/ })).toBeInTheDocument();

    // the detail of each other status also has View trace
    for (const [id, name] of [["run-run", "Runner"], ["run-ok", "Done Agent"], ["run-x", "Cancelled Agent"]] as const) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
      expect(nav.search).toContain(`agent=${id}`);
      expect(screen.getByRole("button", { name: new RegExp(`^View trace ${name}`) })).toBeInTheDocument();
    }
  });
});

describe("MultiAgentRunView — URL state", () => {
  it("S24 AC-28: a reload restores the view, the agent tab and the open sidebar from the URL", async () => {
    setup(ALL, "view=tabs&agent=run-ok&trace=run-ok");

    // the sidebar of the named run is open
    expect(await screen.findByText("Agent run · Done Agent")).toBeInTheDocument();
    // the Tabs view is active with the named agent selected
    expect(screen.getByRole("button", { name: "Tabs + detail" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Done Agent/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("S24 AC-76: an unknown view, agent or run in the URL falls back to Columns, the first agent and a closed sidebar", async () => {
    setup(ALL, "view=sideways&agent=nope&trace=nope");
    await screen.findByRole("region", { name: "Runner" });

    // unknown view → Columns
    expect(screen.getByRole("button", { name: "Columns" })).toHaveAttribute("aria-pressed", "true");
    // unknown trace → no sidebar
    expect(screen.queryByText(/^Agent run ·/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tabs + detail" }));
    // unknown agent in Tabs → the first agent is selected
    expect(await screen.findByRole("button", { name: /^View trace Runner/ })).toBeInTheDocument();
  });
});

describe("MultiAgentRunView — cancel", () => {
  it("S24 AC-36: with one running column, Cancel stops that run only and there is no Cancel all", async () => {
    const api = setup([col("run-run", "Runner", "running"), col("run-ok", "Done Agent", "done")]);
    const cancel = await screen.findByRole("button", { name: /^Cancel Runner/ });

    // one running run: no bulk button
    expect(screen.queryByRole("button", { name: "Cancel all" })).not.toBeInTheDocument();
    fireEvent.click(cancel);
    await vi.waitFor(() => expect(api.count("POST", "/runs/run-run/cancel")).toBe(1));
    // only the running run was cancelled
    expect(api.calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual(["/runs/run-run/cancel"]);
  });

  it("S24 AC-37: with two running columns, Cancel all cancels every running run and no settled one", async () => {
    const api = setup([col("run-run", "Runner", "running"), col("run-two", "Runner Two", "running"), col("run-ok", "Done Agent", "done")]);

    fireEvent.click(await screen.findByRole("button", { name: "Cancel all" }));
    await vi.waitFor(() => expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(2));
    // both running runs, not the done one
    expect(api.calls.filter((c) => c.method === "POST").map((c) => c.path).sort()).toEqual(["/runs/run-run/cancel", "/runs/run-two/cancel"]);
  });
});
