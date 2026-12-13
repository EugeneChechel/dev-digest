// Covers:
//   - an undecided finding offers "Turn into eval case": the user picks must_find (records Accept) or
//     must_not_flag (records Dismiss), then the case modal opens; Cancel closes the chooser
//   - an accepted finding offers "Turn into eval case" and opens the case modal with its draft
//   - a finding that already has a case shows "In eval set" linking to the agent's Evals tab, with no Add button
//   - a dismissed finding also offers "Turn into eval case"
// The API boundary is a routed fetch mock; the vendored Button is not ref-forwarding so focus return is not asserted.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { FindingRecord } from "@devdigest/shared";
import { evalCase, mockApi, renderEval } from "@/test/eval-harness";
import { EvalCaseAction } from "./EvalCaseAction";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: "f1",
    severity: "WARNING",
    category: "bug",
    title: "Off by one",
    file: "src/a.ts",
    start_line: 2,
    end_line: 2,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  } as FindingRecord;
}

describe("EvalCaseAction", () => {
  it("asks an undecided finding for its expectation, records the decision, then opens the case modal", async () => {
    const api = mockApi({
      "POST /findings/f1/accept": { body: { finding: {} } },
      "POST /findings/f1/dismiss": { body: { finding: {} } },
      "GET /findings/f1/eval-case-draft": { status: 500, body: { error: { code: "x", message: "draft unavailable" } } },
      "GET /agents": { body: [] },
    });
    renderEval(<EvalCaseAction finding={finding()} prId="pr1" />);

    fireEvent.click(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" }));
    // the chooser offers both expectations and no request is made yet
    expect(screen.getByRole("group", { name: "Choose the expectation for an eval case from finding Off by one" })).toBeInTheDocument();
    expect(api.count("POST", "/findings/f1/accept")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // Cancel goes back to the single action without deciding the finding
    expect(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" }));
    fireEvent.click(screen.getByRole("button", { name: "must_find (accept)" }));
    // must_find accepts the finding, then the modal loads the draft
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(api.count("POST", "/findings/f1/accept")).toBe(1);
    expect(api.count("POST", "/findings/f1/dismiss")).toBe(0);
    expect(api.count("GET", "/findings/f1/eval-case-draft")).toBeGreaterThan(0);

    cleanup();
    renderEval(<EvalCaseAction finding={finding()} prId="pr1" />);
    fireEvent.click(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" }));
    fireEvent.click(screen.getByRole("button", { name: "must_not_flag (dismiss)" }));
    // must_not_flag dismisses the finding
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(api.count("POST", "/findings/f1/dismiss")).toBe(1);
  });

  it("opens the case modal from Turn into eval case for accepted and dismissed findings", async () => {
    const api = mockApi({
      "GET /findings/f1/eval-case-draft": { status: 500, body: { error: { code: "x", message: "draft unavailable" } } },
      "GET /agents": { body: [] },
    });
    renderEval(<EvalCaseAction finding={finding({ accepted_at: "2026-01-15T09:00:00.000Z" })} prId="pr1" />);

    fireEvent.click(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" }));
    // the modal opens and asks the server for the draft of this finding
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(await screen.findByText("draft unavailable")).toBeInTheDocument();
    expect(api.count("GET", "/findings/f1/eval-case-draft")).toBeGreaterThan(0);

    cleanup();
    renderEval(<EvalCaseAction finding={finding({ dismissed_at: "2026-01-15T09:00:00.000Z" })} prId="pr1" />);
    // a dismissed finding can be added too
    expect(screen.getByRole("button", { name: "Turn finding Off by one into an eval case" })).toBeInTheDocument();
  });

  it("shows In eval set with a link to the agent's Evals tab when a case exists", async () => {
    mockApi({ "GET /eval-cases/case-1": { body: evalCase({ agent_id: "agent-9" }) } });
    renderEval(<EvalCaseAction finding={finding({ eval_case_id: "case-1", accepted_at: "2026-01-15T09:00:00.000Z" })} prId="pr1" />);

    const link = await screen.findByRole("link", { name: "Finding Off by one is in the eval set. Open the Evals tab" });
    // the link goes to the Evals tab of the case's agent
    expect(link).toHaveAttribute("href", "/agents/agent-9?tab=evals");
    // there is no second Add action
    expect(screen.queryByRole("button", { name: /Add finding/ })).not.toBeInTheDocument();
  });
});
