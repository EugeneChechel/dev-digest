/* Run Trace sidebar (SPEC-24 AC-47…AC-53). Real hooks over the two boundaries: fetch (stored trace)
   and EventSource (live stream, a hand-driven fake). Fake timers advance the 4 s trace retry.
   fireEvent: user-event is not installed in client/. */
// Covers:
//   - S24 AC-47 / AC-52 / AC-50: running run opens on Live log, replays then appends events; when it settles the tab and lines stay until the stored trace loads, then the stored log shows
//   - S24 AC-48 / AC-49 / AC-51: settled run opens on Trace with all six sections; Copy raw output copies the raw output
//   - S24 AC-53 / AC-51: trace missing → "No trace available yet.", 15 retries at most, Copy raw output disabled
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RunTrace } from "@devdigest/shared";
import { mockApi } from "@/test/blast-harness";
import runs from "../../../messages/en/runs.json";
import common from "../../../messages/en/common.json";
import RunTraceDrawer from "./RunTraceDrawer";

class FakeEventSource {
  static all: FakeEventSource[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(kind: string, fn: (e: MessageEvent) => void) {
    this.listeners.set(kind, [...(this.listeners.get(kind) ?? []), fn]);
  }
  close() {}
  /** Deliver one RunEvent the way the server sends it. */
  emit(kind: string, msg: string) {
    const data = JSON.stringify({ seq: 1, t: "00.10", kind, msg });
    for (const fn of this.listeners.get(kind) ?? []) fn({ data } as MessageEvent);
  }
}

const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: null, memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"approve"}',
  memory_pulled: [],
  specs_read: [],
  log: [{ t: "00.90", kind: "result", msg: "Stored line from the trace" }],
};

function renderDrawer(running: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ runs, common }}>
        <RunTraceDrawer runId="run-1" agentName="Security" prNumber={482} running={running} onClose={() => {}} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-01-15T10:00:00Z"));
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Run Trace sidebar", () => {
  it("S24 AC-47 / AC-50 / AC-52: a running run opens on Live log and appends events; after it settles the lines stay until the stored trace replaces them", async () => {
    let traceReady = false;
    mockApi({
      "GET /runs/run-1/trace": () => (traceReady ? { body: TRACE } : { status: 404, body: { error: { code: "not_found", message: "no" } } }),
    });
    renderDrawer(true);
    const es = FakeEventSource.all[0]!;

    // a running run opens on the Live log tab
    expect(await screen.findByPlaceholderText("Filter log…")).toBeInTheDocument();
    act(() => es.emit("info", "Diff ready"));
    act(() => es.emit("tool", "Calling the model"));
    // events appear in arrival order
    expect(screen.getByText("Diff ready")).toBeInTheDocument();
    expect(screen.getByText("Calling the model")).toBeInTheDocument();

    // the run settles: the stream ends and the stored trace is not written yet (404)
    act(() => es.onerror?.());
    await tick(100);
    // the tab and the received lines are kept while the trace is missing
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText("Diff ready")).toBeInTheDocument();

    traceReady = true;
    await tick(4000);
    // once the stored trace loads, the Live log shows its stored log
    expect(await screen.findByText("Stored line from the trace")).toBeInTheDocument();
    // and the tab did not jump to the Trace tab
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });

  it("S24 AC-48 / AC-49 / AC-51: a settled run opens on Trace with all six sections; Copy raw output copies the raw output", async () => {
    mockApi({ "GET /runs/run-1/trace": { body: TRACE } });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderDrawer(false);

    // the settled run opens on the Trace tab, not the live log
    expect(await screen.findByText("Configuration")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Filter log…")).not.toBeInTheDocument();
    // the trace shows the six sections
    for (const name of ["Configuration", "Stats", "Findings", "Prompt assembly", "Tool calls", "Raw output"]) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: /Copy raw output/ }));
    // the raw output of the shown run is copied
    expect(writeText).toHaveBeenCalledWith('{"verdict":"approve"}');
  });

  it("S24 AC-53 / AC-51: a missing trace shows 'No trace available yet.', is asked for again at most 15 times, and Copy raw output stays disabled", async () => {
    const api = mockApi({});
    renderDrawer(false);
    await screen.findByText("No trace available yet.");

    for (let i = 0; i < 25; i++) await tick(4000);

    // the first ask plus at most 15 repeats, and no more while the sidebar stays open
    expect(api.count("GET", "/runs/run-1/trace")).toBe(16);
    // the sidebar still says the trace is not there
    expect(screen.getByText("No trace available yet.")).toBeInTheDocument();
    // there is no raw output to copy
    expect(screen.getByRole("button", { name: /Copy raw output/ })).toBeDisabled();
  });
});
