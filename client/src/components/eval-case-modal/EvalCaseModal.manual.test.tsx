// Covers:
//   - manual mode (Case Editor): Save stays disabled until name, PR title, diff and a valid expectation are set
//   - pasting a one-file diff fills the empty file field of the expectation
//   - Save posts the hand-written case to /agents/:id/eval-cases/manual and closes the modal
//   - a server validation error is shown at the top of the form
// The API boundary is a routed fetch mock.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { evalCase, mockApi, renderEval } from "@/test/eval-harness";
import { EvalCaseModal } from "./EvalCaseModal";
import { diffFiles } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DIFF = [
  "diff --git a/src/pay.ts b/src/pay.ts",
  "--- a/src/pay.ts",
  "+++ b/src/pay.ts",
  "@@ -1,1 +1,2 @@",
  " const a = 1;",
  "+const key = 'sk_live_x';",
].join("\n");

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("EvalCaseModal manual mode (Case Editor)", () => {
  it("saves a hand-written case from a pasted diff", async () => {
    let body: Record<string, unknown> | undefined;
    const api = mockApi({
      "POST /agents/agent-1/eval-cases/manual": (b) => {
        body = b as Record<string, unknown>;
        return { status: 201, body: evalCase({ source_finding_id: null }) };
      },
    });
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="manual" agentId="agent-1" onClose={onClose} />);

    const save = screen.getByRole("button", { name: "Save" });
    // nothing filled in yet: Save is off
    expect(save).toBeDisabled();

    fill("Unified diff", DIFF);
    // the only file of the diff fills the expectation's file
    expect(screen.getByLabelText("File (Expectation 1)")).toHaveValue("src/pay.ts");
    fill("PR title", "Hotfix payments");
    fill("Name", "stripe-key-leak");
    fill("Start line (Expectation 1)", "2");
    fill("End line (Expectation 1)", "2");
    // with name, PR title, diff and a valid expectation Save turns on
    expect(save).toBeEnabled();

    fireEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // the case goes to the manual endpoint of this agent with the pasted diff
    expect(api.count("POST", "/agents/agent-1/eval-cases/manual")).toBe(1);
    expect(body).toMatchObject({
      name: "stripe-key-leak",
      pr_title: "Hotfix payments",
      input_diff: DIFF,
      expectations: [{ kind: "must_find", file: "src/pay.ts", start_line: 2, end_line: 2 }],
    });
  });

  it("shows a server validation error at the top", async () => {
    mockApi({
      "POST /agents/agent-1/eval-cases/manual": {
        status: 422,
        body: { error: { code: "eval_case_invalid", message: "input_diff must be a unified diff with at least one hunk", details: { field: "input_diff" } } },
      },
    });
    renderEval(<EvalCaseModal mode="manual" agentId="agent-1" onClose={() => {}} />);
    fill("Unified diff", DIFF);
    fill("PR title", "t");
    fill("Name", "n");
    fill("Start line (Expectation 1)", "2");
    fill("End line (Expectation 1)", "2");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // the server text says what is wrong with the diff
    expect(await screen.findByText("input_diff must be a unified diff with at least one hunk")).toBeInTheDocument();
  });
});

describe("diffFiles", () => {
  it("lists +++ files once, without the b/ prefix and without /dev/null", () => {
    const d = `${DIFF}\n+++ b/src/pay.ts\n+++ /dev/null\n+++ b/README.md`;
    // each changed file once, in order
    expect(diffFiles(d)).toEqual(["src/pay.ts", "README.md"]);
  });
});
