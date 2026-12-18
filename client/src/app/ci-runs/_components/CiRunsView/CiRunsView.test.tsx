// Covers:
//   - AC-13/NFR-1: stored runs show while GitHub is refreshed; opening the page and Refresh each ask for a refresh; at most 100 rows
//   - AC-14/EC-6/NFR-3: every column, "—" for unknown values, the failure reason as text, "View job" only for github.com URLs
//   - AC-15: a repo that fails to refresh is listed with its reason and the stored runs stay
//   - EC-3: the empty state when there are no runs
//   - NFR-2: the page makes no model call (only the runs list and the refresh are requested)
// fetch is the mocked boundary; AppShell is a stand-in; fireEvent because user-event is not installed.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { mockApi, renderCi, runFixture } from "@/test/ci-harness";
import { CiRunsView } from "./CiRunsView";

vi.mock("next/navigation", () => ({ usePathname: () => "/ci-runs", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const RUNS = "GET /ci/runs";
const REFRESH = "POST /ci/refresh";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CiRunsView", () => {
  it("AC-13 shows stored runs while the refresh is pending, refreshes on open and on Refresh (NFR-1, NFR-2)", async () => {
    const api = mockApi({ [RUNS]: { body: [runFixture()] }, [REFRESH]: { body: { imported: 0, errors: [] } } });
    // hold the refresh open, as a slow GitHub would
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/ci/refresh") ? gate.then(() => inner(input, init)) : inner(input, init),
    );
    renderCi(<CiRunsView />);
    // the stored run is visible while GitHub is still being read
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Refreshing/ })).toBeDisabled();
    release();
    await waitFor(() => expect(api.count("POST", "/ci/refresh")).toBe(1));
    // the button comes back and clicking it asks again
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.count("POST", "/ci/refresh")).toBe(2));
    // nothing but runs and refresh was requested
    expect(api.calls.every((c) => c.path.startsWith("/ci/"))).toBe(true);
  });

  it("AC-14 (NFR-7, NFR-8) shows every column, a dash for unknown values and the failure reason as plain text; NFR-3 links only github.com", async () => {
    mockApi({
      [RUNS]: {
        body: [
          runFixture(),
          runFixture({ id: "r2", status: "failed", agent: null, agent_id: null, verdict: null, findings_count: null, cost_usd: null, duration_ms: null, pr_number: null, head_sha: null, error: "<img src=x onerror=alert(1)> no artifact", github_url: "https://evil.example/run" }),
        ],
      },
      [REFRESH]: { body: { imported: 0, errors: [] } },
    });
    renderCi(<CiRunsView />);
    const rows = await screen.findAllByRole("row");
    const ok = within(rows[1]!);
    // the full run: PR, repo, commit (short SHA), agent, status, verdict, findings, cost, duration
    for (const text of ["#7", "acme/api", "0123456", "Security Reviewer", "Succeeded", "Comment", "3", "$0.012", "12.5s"]) expect(ok.getByText(text)).toBeInTheDocument();
    // its job link goes to GitHub
    expect(ok.getByRole("link", { name: "View job for acme/api #7" })).toHaveAttribute("href", "https://github.com/acme/api/actions/runs/1");
    const failed = within(rows[2]!);
    // unknown values are dashes
    expect(failed.getAllByText("—").length).toBeGreaterThanOrEqual(6);
    // the reason is text, not markup
    expect(failed.getByText(/<img src=x onerror=alert\(1\)> no artifact/)).toBeInTheDocument();
    expect(rows[2]!.querySelector("img")).toBeNull();
    // a non-GitHub URL is not a link
    expect(failed.queryByRole("link")).not.toBeInTheDocument();
  });

  it("AC-15 lists a repo that failed to refresh with its reason and keeps the stored runs", async () => {
    mockApi({
      [RUNS]: { body: [runFixture()] },
      [REFRESH]: { body: { imported: 0, errors: [{ repo: "acme/web", message: "Bad credentials" }] } },
    });
    renderCi(<CiRunsView />);
    // the failing repo and its reason
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("acme/web");
    expect(alert).toHaveTextContent("Bad credentials");
    // the stored run is still there
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
  });

  it("AC-15 keeps the stored runs when the whole refresh fails", async () => {
    mockApi({ [RUNS]: { body: [runFixture()] }, [REFRESH]: { status: 502, body: { error: { code: "x", message: "GitHub down" } } } });
    renderCi(<CiRunsView />);
    // the failure is shown with its reason
    expect(await screen.findByRole("alert")).toHaveTextContent("GitHub down");
    // and the table stays
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
  });

  it("NFR-1 renders at most 100 rows", async () => {
    mockApi({
      [RUNS]: { body: Array.from({ length: 120 }, (_, i) => runFixture({ id: `r${i}`, pr_number: i })) },
      [REFRESH]: { body: { imported: 0, errors: [] } },
    });
    renderCi(<CiRunsView />);
    // header + 100 rows
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(101));
  });

  it("EC-3 shows the empty state when there are no runs", async () => {
    mockApi({ [RUNS]: { body: [] }, [REFRESH]: { body: { imported: 0, errors: [] } } });
    renderCi(<CiRunsView />);
    // the empty state with its call to action
    expect(await screen.findByText("No CI runs yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up CI for an agent" })).toBeInTheDocument();
  });
});
