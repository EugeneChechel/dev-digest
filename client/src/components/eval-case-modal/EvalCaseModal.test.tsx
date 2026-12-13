// Covers:
//   - draft mode: loads the draft, preselects its agent, Save posts the case without the diff and closes the modal
//   - draft mode: a must_not_flag expectation needs the confirmation checkbox before Save is enabled
//   - draft mode: a server "head moved" error shows the message and a Reload draft action
//   - draft mode: an already saved finding shows "Already in eval set" and no Save button
//   - edit mode: Save sends only name, notes and expectations of the stored case
// The API boundary is a routed fetch mock; PR text is asserted as plain text.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { EvalCaseDraft } from "@devdigest/shared";
import { evalCase, mockApi, renderEval, type Routes } from "@/test/eval-harness";
import { EvalCaseModal } from "./EvalCaseModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draft(over: Partial<EvalCaseDraft> = {}): EvalCaseDraft {
  return {
    source_finding_id: "f1",
    name: "off-by-one",
    agent: { id: "agent-1", name: "Reviewer" },
    expectation: { kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2 },
    scope: "file",
    input_diff: "diff --git a/src/a.ts b/src/a.ts\n+const b = 2;\n",
    input_bytes: 50,
    too_large: false,
    pr_title: "Add <b>bold</b> title",
    pr_body: null,
    head_sha: "sha-1",
    input_sha256: "hash-1",
    location_in_diff: true,
    existing_case_id: null,
    ...over,
  };
}

const AGENTS = [{ id: "agent-1", name: "Reviewer" }];

function routes(over: Routes = {}): Routes {
  return {
    "GET /findings/f1/eval-case-draft": { body: draft() },
    "GET /agents": { body: AGENTS },
    ...over,
  };
}

describe("EvalCaseModal (draft)", () => {
  it("saves the draft without the diff and closes", async () => {
    let posted: Record<string, unknown> | undefined;
    mockApi(
      routes({
        "POST /agents/agent-1/eval-cases": (body) => {
          posted = body as Record<string, unknown>;
          return { status: 201, body: evalCase() };
        },
      }),
    );
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={onClose} />);

    // the proposed name is filled in once the draft loads
    const name = await screen.findByLabelText("Name");
    await waitFor(() => expect(name).toHaveValue("off-by-one"));
    // the PR title is shown as plain text, not parsed as HTML
    expect(screen.getByText("Add <b>bold</b> title")).toBeInTheDocument();
    // the agent of the finding is preselected
    await waitFor(() => expect(screen.getByLabelText("Agent")).toHaveValue("agent-1"));

    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    // the case is created from the draft identity and the diff is not sent back
    expect(posted).toMatchObject({ source_finding_id: "f1", scope: "file", head_sha: "sha-1", name: "off-by-one" });
    expect(posted).not.toHaveProperty("input_diff");
  });

  it("requires the confirmation for a must_not_flag expectation", async () => {
    mockApi(
      routes({
        "GET /findings/f1/eval-case-draft": {
          body: draft({ expectation: { kind: "must_not_flag", file: "src/a.ts", start_line: 2, end_line: 2 } }),
        },
      }),
    );
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);

    const save = await screen.findByRole("button", { name: "Save" });
    const confirm = await screen.findByLabelText("I confirm this location should not be flagged");
    await waitFor(() => expect(screen.getByLabelText("Agent")).toHaveValue("agent-1"));
    // without the confirmation the case cannot be saved
    expect(save).toBeDisabled();
    fireEvent.click(confirm);
    // after confirming it can
    await waitFor(() => expect(save).toBeEnabled());
  });

  it("offers Reload draft when the PR head moved", async () => {
    mockApi(
      routes({
        "POST /agents/agent-1/eval-cases": {
          status: 409,
          body: { error: { code: "eval_case_head_changed", message: "The pull request head moved since the draft." } },
        },
      }),
    );
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={onClose} />);

    const save = await screen.findByRole("button", { name: "Save" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    // the localized message for the code is shown and the user can reload the draft
    expect(await screen.findByRole("alert")).toHaveTextContent("The PR head moved since this draft was loaded.");
    expect(screen.getByRole("button", { name: "Reload draft" })).toBeInTheDocument();
    // the modal stays open so edits are not lost
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows Already in eval set and no Save for a finding that has a case", async () => {
    mockApi(
      routes({
        "GET /findings/f1/eval-case-draft": { body: draft({ existing_case_id: "case-1" }) },
        "GET /eval-cases/case-1": { body: evalCase() },
      }),
    );
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);
    // the finding is already saved: link out instead of a second save
    expect(await screen.findByText("Already in eval set")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Open Evals" })).toHaveAttribute("href", "/agents/agent-1?tab=evals");
  });
});

describe("EvalCaseModal (edit)", () => {
  it("sends only name, notes and expectations", async () => {
    let put: Record<string, unknown> | undefined;
    mockApi({
      "PUT /eval-cases/case-1": (body) => {
        put = body as Record<string, unknown>;
        return { body: evalCase({ name: "renamed" }) };
      },
    });
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="edit" evalCase={evalCase()} onClose={onClose} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // the frozen input and PR fields are never part of an edit
    expect(put).toEqual({
      name: "renamed",
      notes: null,
      expectations: [{ kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2 }],
    });
  });
});
