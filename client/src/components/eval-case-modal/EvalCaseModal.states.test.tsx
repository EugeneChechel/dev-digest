// Covers:
//   - AC-6: switching "Include whole PR diff" reloads the draft with scope pr / file and keeps the edited name
//   - AC-8: a draft with location_in_diff false shows the "not in the diff anymore" warning
//   - AC-10: a draft without an agent keeps Save disabled until an agent is picked
//   - AC-14: a draft that fails to load shows the error with Retry, and Retry loads it
//   - AC-15: a too large draft shows the size and the 200 KB limit and keeps Save disabled
//   - AC-12 / CR-1: a 422 on expectations[0].end_line is shown once, as plain text, and the modal stays open
//   - AC-48 / NFR-7: focus moves into the modal, Tab wraps inside it, Esc closes it and focus is handed back
//   - NFR-6: the loading state of the draft is announced
// The API boundary is a fetch stub (the draft route answers per `scope` query); fixed clock via the harness `now`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { EvalCaseDraft } from "@devdigest/shared";
import { evalCase, mockApi, NOW, renderEval } from "@/test/eval-harness";
import { EvalCaseModal } from "./EvalCaseModal";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
    pr_title: "Add b",
    pr_body: null,
    head_sha: "sha-1",
    input_sha256: "hash-1",
    location_in_diff: true,
    existing_case_id: null,
    ...over,
  };
}

const AGENTS = [{ id: "agent-1", name: "Reviewer" }];

/** Fetch stub whose draft answer depends on the `scope` query (the shared mockApi ignores queries). */
function stubDraftByScope(byScope: Record<"file" | "pr", EvalCaseDraft>) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      urls.push(`${url.pathname}${url.search}`);
      const body =
        url.pathname === "/findings/f1/eval-case-draft"
          ? byScope[url.searchParams.get("scope") === "pr" ? "pr" : "file"]
          : url.pathname === "/agents"
            ? AGENTS
            : null;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return urls;
}

const saveButton = () => screen.getByRole("button", { name: "Save" });

describe("EvalCaseModal draft states", () => {
  it("AC-6: toggling the whole-PR diff reloads the draft and keeps the edited name", async () => {
    const urls = stubDraftByScope({
      file: draft(),
      pr: draft({ scope: "pr", input_bytes: 120, input_diff: "diff --git a/src/pr.ts b/src/pr.ts\n+whole-pr\n" }),
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);

    const name = await screen.findByLabelText("Name");
    await waitFor(() => expect(name).toHaveValue("off-by-one"));
    fireEvent.change(name, { target: { value: "my-edit" } });

    fireEvent.click(screen.getByRole("checkbox", { name: /Include whole PR diff/ }));
    // the draft is requested again with scope pr
    await waitFor(() => expect(urls).toContain("/findings/f1/eval-case-draft?scope=pr"));
    // the PR-scope input is shown once it has loaded
    expect(await screen.findByText(/whole-pr/)).toBeInTheDocument();
    // the edited name survives the reload
    expect(screen.getByLabelText("Name")).toHaveValue("my-edit");

    fireEvent.click(screen.getByRole("checkbox", { name: /Include whole PR diff/ }));
    await waitFor(() => expect(urls.filter((u) => u.endsWith("scope=file")).length).toBeGreaterThanOrEqual(1));
    // switching back to the file scope keeps it too
    await waitFor(() => expect(screen.queryByText(/whole-pr/)).not.toBeInTheDocument());
    expect(screen.getByLabelText("Name")).toHaveValue("my-edit");
  });

  it("AC-8: warns when the location is not in the diff anymore", async () => {
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: draft({ location_in_diff: false }) },
      "GET /agents": { body: AGENTS },
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);
    // the user is told to adjust the lines or that the PR changed
    expect(
      await screen.findByText("This location is not in the diff anymore — adjust the lines or the PR has changed"),
    ).toBeInTheDocument();
  });

  it("AC-10: without an agent Save stays disabled until one is picked", async () => {
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: draft({ agent: null }) },
      "GET /agents": { body: AGENTS },
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);

    const select = await screen.findByLabelText("Agent");
    await waitFor(() => expect(screen.getByRole("option", { name: "Reviewer" })).toBeInTheDocument());
    // no agent is chosen, the hint says why Save is off
    expect(select).toHaveValue("");
    expect(screen.getByText("Pick an agent to save the case.")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    fireEvent.change(select, { target: { value: "agent-1" } });
    // picking an agent of the workspace enables Save
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.queryByText("Pick an agent to save the case.")).not.toBeInTheDocument();
  });

  it("AC-14: a failed draft load shows the error with Retry that loads it", async () => {
    let calls = 0;
    mockApi({
      "GET /findings/f1/eval-case-draft": () => {
        calls += 1;
        return calls === 1 ? { status: 500, body: { error: { code: "boom", message: "Draft service down" } } } : { body: draft() };
      },
      "GET /agents": { body: AGENTS },
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);

    // the load error is shown with the server message
    expect(await screen.findByRole("alert")).toHaveTextContent("Draft service down");
    // there is nothing to save yet
    expect(saveButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    // Retry loads the draft into the form
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("off-by-one"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("AC-15: a too large draft shows size and limit and cannot be saved", async () => {
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: draft({ too_large: true, input_bytes: 300 * 1024, input_diff: "" }) },
      "GET /agents": { body: AGENTS },
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);

    // the size and the 200 KB limit are named
    expect(
      await screen.findByText("The input is 300 KB, over the 200 KB limit. Narrow it to the file diff to save."),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Agent")).toHaveValue("agent-1"));
    // everything else is valid, yet Save stays disabled because of the size
    expect(saveButton()).toBeDisabled();
  });

  it("AC-12: a 422 on end_line is shown next to the expectations, not as a top banner", async () => {
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: draft() },
      "GET /agents": { body: AGENTS },
      "POST /agents/agent-1/eval-cases": {
        status: 422,
        body: {
          error: {
            code: "eval_case_invalid",
            message: "end_line must be at most 5000 lines past start_line",
            details: { field: "expectations[0].end_line" },
          },
        },
      },
    });
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={onClose} />);
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());

    const alert = await screen.findByRole("alert");
    // the server text is shown as plain text
    expect(alert).toHaveTextContent("end_line must be at most 5000 lines past start_line");
    // it is shown once, by the field, not repeated as a second banner
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    // the modal stays open so the user can fix the range
    expect(onClose).not.toHaveBeenCalled();
  });

  it("NFR-6: announces the loading state while the draft is on its way", () => {
    mockApi({
      "GET /findings/f1/eval-case-draft": () => ({ body: draft() }),
      "GET /agents": { body: AGENTS },
    });
    renderEval(<EvalCaseModal mode="draft" findingId="f1" onClose={vi.fn()} />);
    // before the first answer the user sees a status, not an empty form
    expect(screen.getByRole("status")).toHaveTextContent("Loading draft…");
  });
});

describe("EvalCaseModal focus (AC-48)", () => {
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  async function open(onClose = vi.fn(), onReturnFocus = vi.fn()) {
    mockApi({
      "GET /findings/f1/eval-case-draft": { body: draft() },
      "GET /agents": { body: AGENTS },
    });
    const view = renderEval(
      <EvalCaseModal mode="draft" findingId="f1" onClose={onClose} onReturnFocus={onReturnFocus} />,
    );
    await waitFor(() => expect(saveButton()).toBeEnabled());
    return { dialog: screen.getByRole("dialog"), onClose, onReturnFocus, view };
  }

  it("keeps Tab inside the dialog, wrapping at both ends", async () => {
    const { dialog } = await open();
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0]!;
    const last = items[items.length - 1]!;
    // focus moved into the dialog when it opened
    expect(dialog.contains(document.activeElement)).toBe(true);

    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    // Tab on the last control wraps to the first one
    expect(first).toHaveFocus();

    first.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    // Shift+Tab on the first control wraps to the last one
    expect(last).toHaveFocus();
  });

  it("closes on Esc and hands focus back to the opener when it unmounts", async () => {
    const { onClose, onReturnFocus, view } = await open();
    fireEvent.keyDown(document, { key: "Escape" });
    // Esc asks the modal to close
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onReturnFocus).not.toHaveBeenCalled();
    view.unmount();
    // closing restores focus to the control that opened it
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
  });

  it("edit mode closes on Esc as well", () => {
    mockApi({});
    const onClose = vi.fn();
    renderEval(<EvalCaseModal mode="edit" evalCase={evalCase()} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    // the edit dialog behaves like the draft dialog
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
