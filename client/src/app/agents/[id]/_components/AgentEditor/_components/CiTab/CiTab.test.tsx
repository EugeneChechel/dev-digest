// Covers:
//   - AC-2: a non-OpenRouter agent has Add to CI disabled with the reason
//   - AC-11/EC-2: installations with repo, version and latest run status (or "Waiting for first run"), "Not in CI yet" when empty, at most 10 recent runs
//   - AC-12: choosing a "Fail CI on" option saves it to the agent and shows "Export again to apply it in CI"
//   - EC-7: a failed save puts the selector back to the stored value and shows an error
//   - AC-1: Add to CI opens the Export Wizard
//   - NFR-2: the tab reads stored data only (no refresh from GitHub, no export call)
// fetch is the mocked boundary; fireEvent because user-event is not installed.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { agentFixture, installationFixture, mockApi, renderCi, REPOS, runFixture } from "@/test/ci-harness";
import { Providers } from "@/lib/providers";
import { CiTab } from "./CiTab";

vi.mock("next/navigation", () => ({ usePathname: () => "/agents/ag1", useRouter: () => ({ push: vi.fn() }) }));

const INST = "GET /ci/installations";
const RUNS = "GET /ci/runs";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CiTab", () => {
  it("AC-11 shows each installation with version and status, and at most 10 recent runs; NFR-2 reads stored data only", async () => {
    const api = mockApi({
      [INST]: { body: [installationFixture(), installationFixture({ id: "i2", repo: "acme/web", workflow_version: 1, last_run_status: "failed" })] },
      [RUNS]: { body: Array.from({ length: 12 }, (_, i) => runFixture({ id: `r${i}`, pr_number: 100 + i })) },
    });
    renderCi(<CiTab agent={agentFixture()} />);
    const section = await screen.findByRole("region", { name: "Installations" });
    // the repo, the workflow version and the first-run placeholder
    const first = (await within(section).findByText("acme/api")).closest("li")!;
    expect(first).toHaveTextContent("v2");
    expect(first).toHaveTextContent("Waiting for first run");
    // the latest run status of the other installation
    expect(within(section).getByText("acme/web").closest("li")).toHaveTextContent("Failed");
    // only 10 of the 12 runs are listed (header row + 10)
    const runs = await screen.findByRole("region", { name: "Recent CI runs" });
    await waitFor(() => expect(within(runs).getAllByRole("row")).toHaveLength(11));
    // the tab never asks GitHub or exports
    expect(api.count("POST", "/ci/refresh") + api.count("POST", "/agents/ag1/export-ci")).toBe(0);
  });

  it("EC-2 says the agent is not in CI yet and AC-1 opens the wizard from Add to CI", async () => {
    mockApi({ [INST]: { body: [] }, [RUNS]: { body: [] }, "GET /repos": { body: REPOS } });
    renderCi(<CiTab agent={agentFixture()} />);
    // empty states
    expect(await screen.findByText("Not in CI yet")).toBeInTheDocument();
    expect(await screen.findByText("No CI runs yet.")).toBeInTheDocument();
    // the button opens the wizard on its first step
    fireEvent.click(screen.getByRole("button", { name: "Add to CI" }));
    expect(await screen.findByText("Step 1 of 4: Target")).toBeInTheDocument();
  });

  it("AC-2 disables Add to CI and gives the reason for a non-OpenRouter agent", async () => {
    mockApi({ [INST]: { body: [] }, [RUNS]: { body: [] } });
    renderCi(<CiTab agent={agentFixture({ provider: "openai" })} />);
    // the action is unavailable
    expect(screen.getByRole("button", { name: "Add to CI" })).toBeDisabled();
    // and the reason says what to change
    expect(screen.getByText(/CI export needs the OpenRouter provider/)).toBeInTheDocument();
  });

  it("AC-12 saves the chosen gate to the agent and says to export again", async () => {
    let body: unknown;
    mockApi({
      [INST]: { body: [] },
      [RUNS]: { body: [] },
      "PUT /agents/ag1": (b) => {
        body = b;
        return { body: agentFixture({ ci_fail_on: "warning" }) };
      },
    });
    renderCi(<CiTab agent={agentFixture()} />);
    // the stored value is selected
    expect(screen.getByRole("radio", { name: "Critical" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Warning +" }));
    // the agent is updated with the new gate
    expect(await screen.findByText("Export again to apply it in CI")).toBeInTheDocument();
    expect(body).toEqual({ ci_fail_on: "warning" });
  });

  it("EC-7 returns the selector to the stored value and shows an error when saving fails", async () => {
    mockApi({
      [INST]: { body: [] },
      [RUNS]: { body: [] },
      "PUT /agents/ag1": { status: 500, body: { error: { code: "internal", message: "db down" } } },
    });
    // the real Providers: the error is surfaced by the app-wide mutation toast
    renderCi(
      <Providers>
        <CiTab agent={agentFixture()} />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Any" }));
    // the radio goes back to the stored value
    await waitFor(() => expect(screen.getByRole("radio", { name: "Critical" })).toBeChecked());
    // no false "saved" notice, and the failure is visible to the user
    expect(screen.queryByText("Export again to apply it in CI")).not.toBeInTheDocument();
    expect(await screen.findByText(/db down/)).toBeInTheDocument();
  });
});
