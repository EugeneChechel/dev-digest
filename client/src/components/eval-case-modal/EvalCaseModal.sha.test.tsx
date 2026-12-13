// Covers:
//   - CR-10: draft mode sends the draft's input_sha256 unchanged in the POST that creates the case
// The API boundary is a routed fetch mock.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { EvalCaseDraft } from "@devdigest/shared";
import { evalCase, mockApi, renderEval } from "@/test/eval-harness";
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
  input_sha256: "sha256-of-this-draft",
  location_in_diff: true,
  existing_case_id: null,
};

describe("EvalCaseModal draft sha256", () => {
  it("posts the draft's input_sha256 so the server can detect a changed diff", async () => {
    let posted: Record<string, unknown> | undefined;
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: DRAFT },
      "GET /agents": { body: [{ id: "agent-1", name: "Reviewer" }] },
      "POST /agents/agent-1/eval-cases": (body) => {
        posted = body as Record<string, unknown>;
        return { status: 201, body: evalCase() };
      },
    });
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={onClose} />);

    const save = await screen.findByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    // the create request carries the hash exactly as the draft delivered it
    expect(posted).toMatchObject({ input_sha256: "sha256-of-this-draft", head_sha: "sha-1" });
  });
});
