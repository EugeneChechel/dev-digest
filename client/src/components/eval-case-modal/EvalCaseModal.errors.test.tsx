// Covers:
//   - CR-7: a known server error code shows the localized text from eval.errors, not the server message
//   - CR-7: an unknown error code shows the server message as plain text
//   - CR-7: an error with details.field keeps the server text next to the field, even for a known code
// The API boundary is a routed fetch mock that answers the Save POST with an error.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { EvalCaseDraft } from "@devdigest/shared";
import { mockApi, renderEval, type Routes } from "@/test/eval-harness";
import { EvalCaseModal } from "./EvalCaseModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DRAFT: EvalCaseDraft = {
  source_finding_id: "f1",
  name: "off-by-one",
  agent: { id: "agent-1", name: "Reviewer" },
  expectation: { kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2 },
  scope: "file",
  input_diff: "diff --git a/src/a.ts b/src/a.ts\n+const b = 2;\n",
  input_bytes: 50,
  too_large: false,
  pr_title: "Add b",
  pr_body: null,
  head_sha: "sha-1",
  input_sha256: "hash-1",
  location_in_diff: true,
  existing_case_id: null,
};

async function saveWithError(status: number, error: { code: string; message: string; details?: unknown }) {
  const routes: Routes = {
    "GET /findings/f1/eval-case-draft": { body: DRAFT },
    "GET /agents": { body: [{ id: "agent-1", name: "Reviewer" }] },
    "POST /agents/agent-1/eval-cases": { status, body: { error } },
  };
  mockApi(routes);
  renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);
  const save = await screen.findByRole("button", { name: "Save" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  return screen.findAllByRole("alert");
}

describe("EvalCaseModal server errors (CR-7)", () => {
  it("shows the localized text for a known code instead of the server message", async () => {
    const alerts = await saveWithError(422, {
      code: "eval_expectations_overlap",
      message: "SERVER-ENGLISH-OVERLAP",
    });
    // the localized text from eval.errors is shown
    expect(alerts[0]).toHaveTextContent("A must find and a must not flag expectation overlap.");
    // the server message is not
    expect(screen.queryByText("SERVER-ENGLISH-OVERLAP")).not.toBeInTheDocument();
  });

  it("shows the server message for a code without a localized text", async () => {
    const alerts = await saveWithError(500, { code: "something_new", message: "Server says <b>no</b>" });
    // an unknown code falls back to the server message, rendered as plain text
    expect(alerts[0]).toHaveTextContent("Server says <b>no</b>");
  });

  it("keeps the server text next to the field when the error names a field", async () => {
    await saveWithError(422, {
      code: "eval_case_invalid",
      message: "Expectation 1: end line 400 is past the cap",
      details: { field: "expectations[0].end_line" },
    });
    // the server text says which value is wrong and is shown once
    expect(await screen.findAllByText("Expectation 1: end line 400 is past the cap")).toHaveLength(1);
    // the generic localized text for that code does not replace it
    expect(screen.queryByText("The case is not valid.")).not.toBeInTheDocument();
  });
});
