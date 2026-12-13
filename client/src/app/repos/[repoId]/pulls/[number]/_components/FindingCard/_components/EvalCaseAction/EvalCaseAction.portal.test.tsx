// Covers:
//   - CR-6: the case modal is rendered in document.body, not inside the (muted) container of the finding card
//   - CR-6: closing the modal with Esc puts focus back on the "Turn into eval case" button
//   - CR-6: closing the modal with its Close button puts focus back on the "Turn into eval case" button
// The API boundary is a routed fetch mock; the card container stands in for a muted FindingCard.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { EvalCaseDraft, FindingRecord } from "@devdigest/shared";
import { mockApi, renderEval } from "@/test/eval-harness";
import { EvalCaseAction } from "./EvalCaseAction";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FINDING = {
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
  accepted_at: "2026-01-15T09:00:00.000Z",
  dismissed_at: null,
} as FindingRecord;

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

async function openModal() {
  mockApi({
    "GET /findings/f1/eval-case-draft": { body: DRAFT },
    "GET /agents": { body: [{ id: "agent-1", name: "Reviewer" }] },
  });
  const view = renderEval(
    <div style={{ opacity: 0.6 }}>
      <EvalCaseAction finding={FINDING} prId="pr1" />
    </div>,
  );
  const trigger = screen.getByRole("button", { name: "Turn finding Off by one into an eval case" });
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Save" })).toBeEnabled());
  return { view, trigger, dialog };
}

describe("EvalCaseAction modal (CR-6)", () => {
  it("renders the modal in document.body, outside the card container", async () => {
    const { view, dialog } = await openModal();
    // the dialog is not a descendant of the muted card container (a translucent stacking context)
    expect(view.container.contains(dialog)).toBe(false);
    // it is attached to the document body instead
    expect(document.body.contains(dialog)).toBe(true);
  });

  it("returns focus to the Add button after Esc", async () => {
    const { trigger, dialog } = await openModal();
    // focus moved into the modal when it opened
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // focus is back on the button that opened the modal
    expect(trigger).toHaveFocus();
  });

  it("returns focus to the Add button after the Close button", async () => {
    const { trigger, dialog } = await openModal();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // focus is back on the button that opened the modal
    expect(trigger).toHaveFocus();
  });
});
