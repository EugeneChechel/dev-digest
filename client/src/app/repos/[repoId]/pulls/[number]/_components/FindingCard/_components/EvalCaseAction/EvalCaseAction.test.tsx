// Covers:
//   - an undecided finding has no eval action
//   - an accepted finding offers "Add to eval set" and opens the case modal with its draft
//   - a finding that already has a case shows "In eval set" linking to the agent's Evals tab, with no Add button
//   - a dismissed finding also offers "Add to eval set"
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
  it("renders nothing for an undecided finding", () => {
    mockApi({});
    renderEval(<EvalCaseAction finding={finding()} prId="pr1" />);
    // the finding must be accepted or dismissed first
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("opens the case modal from Add to eval set for accepted and dismissed findings", async () => {
    const api = mockApi({
      "GET /findings/f1/eval-case-draft": { status: 500, body: { error: { code: "x", message: "draft unavailable" } } },
      "GET /agents": { body: [] },
    });
    renderEval(<EvalCaseAction finding={finding({ accepted_at: "2026-01-15T09:00:00.000Z" })} prId="pr1" />);

    fireEvent.click(screen.getByRole("button", { name: "Add finding Off by one to eval set" }));
    // the modal opens and asks the server for the draft of this finding
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(await screen.findByText("draft unavailable")).toBeInTheDocument();
    expect(api.count("GET", "/findings/f1/eval-case-draft")).toBeGreaterThan(0);

    cleanup();
    renderEval(<EvalCaseAction finding={finding({ dismissed_at: "2026-01-15T09:00:00.000Z" })} prId="pr1" />);
    // a dismissed finding can be added too
    expect(screen.getByRole("button", { name: "Add finding Off by one to eval set" })).toBeInTheDocument();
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
