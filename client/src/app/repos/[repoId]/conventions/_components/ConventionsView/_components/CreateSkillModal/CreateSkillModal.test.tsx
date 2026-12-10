/* CreateSkillModal — default body, rebuild/regenerate, slug and duplicate-name checks, exactly one POST,
   Esc / discard, focus trap (SPEC-20 AC-37…AC-55; NFR-2, NFR-3). fireEvent: user-event is not installed. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { candidate, mockApi, renderConventions } from "@/test/conventions-harness";
import { CreateSkillModal } from "./CreateSkillModal";

vi.mock("next/navigation", () => ({ usePathname: () => "/repos/r1/conventions", useRouter: () => ({ push: vi.fn() }) }));

const ACCEPTED = [
  candidate({ id: "a", rule: "Use strict TypeScript", category: "typescript", confidence: 0.9, status: "accepted", accepted: true }),
  candidate({ id: "b", rule: "Name tests *.test.ts", category: "testing", confidence: 0.7, status: "accepted", accepted: true }),
  candidate({ id: "c", rule: "Already in a skill", category: "testing", confidence: 0.6, status: "accepted", accepted: true, skill: { id: "s0", name: "old-skill" } }),
];
const SKILL = { id: "sk1", name: "repo-conventions" };
const ROUTES = { "GET /repos": { body: [] }, "GET /skills": { body: [{ id: "s0", name: "taken-name" }] } };

const body = () => screen.getByRole("textbox", { name: "Body" }) as HTMLTextAreaElement;
const name = () => screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;

function open(over: { onClose?: () => void; onCreated?: (s: unknown) => void } = {}) {
  const onClose = over.onClose ?? vi.fn();
  const onCreated = over.onCreated ?? vi.fn();
  const onReturnFocus = vi.fn();
  renderConventions(
    <CreateSkillModal
      repoId="r1"
      fullName="acme/payments-api"
      accepted={ACCEPTED}
      onClose={onClose}
      onCreated={onCreated as never}
      onReturnFocus={onReturnFocus}
    />,
  );
  return { onClose, onCreated, onReturnFocus };
}

beforeEach(() => vi.useRealTimers());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CreateSkillModal", () => {
  it("pre-checks the accepted candidates that are in no skill, builds the body from them, and rebuilds it when the selection or name changes until the user edits it", async () => {
    mockApi(ROUTES);
    open();
    await screen.findByRole("dialog");
    // the candidate already in a skill starts unchecked and is not in the body
    expect(screen.getByRole("checkbox", { name: /Use strict TypeScript/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Already in a skill/ })).not.toBeChecked();
    expect(body().value).toContain("# repo-conventions");
    expect(body().value).toContain("Use strict TypeScript");
    expect(body().value).not.toContain("Already in a skill");

    fireEvent.click(screen.getByRole("checkbox", { name: /Name tests/ }));
    // unchecking a rule removes it from the untouched body
    expect(body().value).not.toContain("Name tests *.test.ts");
    fireEvent.change(name(), { target: { value: "ts-rules" } });
    expect(body().value).toContain("# ts-rules");

    fireEvent.change(body(), { target: { value: "# my own body" } });
    fireEvent.change(name(), { target: { value: "ts-rules-2" } });
    // after a manual edit the body is no longer rebuilt …
    expect(body().value).toBe("# my own body");
    // … until the user asks for it
    fireEvent.click(screen.getByRole("button", { name: "Regenerate body" }));
    expect(body().value).toContain("# ts-rules-2");
  });

  it("blocks a name that is not a slug, and only warns (stays creatable) when the name is taken", async () => {
    mockApi(ROUTES);
    open();
    await screen.findByRole("dialog");
    const create = () => screen.getByRole("button", { name: "Create skill" });
    fireEvent.change(name(), { target: { value: "Not A Slug" } });
    // slug error and a disabled submit
    expect(screen.getByText("A slug — lowercase letters, digits and dashes.")).toBeInTheDocument();
    expect(create()).toBeDisabled();
    fireEvent.change(name(), { target: { value: "taken-name" } });
    // the duplicate is only a notice
    expect(await screen.findByText(/already exists; a new one will be created/)).toBeInTheDocument();
    expect(create()).toBeEnabled();
  });

  it("creates the skill with ONE request carrying only the checked ids and enabled off, even on a double click, then reports it", async () => {
    let resolvePost!: () => void;
    const gate = new Promise<void>((r) => (resolvePost = r));
    const posts: unknown[] = [];
    mockApi({
      ...ROUTES,
      "POST /repos/r1/conventions/skills": (b) => {
        posts.push(b);
        return { status: 201, body: SKILL };
      },
    });
    // hold the response so a second click lands while the first request is in flight
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
      if (String(a[0]).includes("/conventions/skills")) await gate;
      return realFetch(...a);
    });
    const { onCreated } = open();
    await screen.findByRole("dialog");
    const create = screen.getByRole("button", { name: "Create skill" });
    fireEvent.click(create);
    fireEvent.click(create);
    resolvePost();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(SKILL));
    // exactly one POST, only the pre-checked candidates, and the skill is NOT enabled
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ name: "repo-conventions", type: "convention", enabled: false, candidate_ids: ["a", "b"] });
  });

  it("a failed create keeps the modal open with an inline error and the typed values", async () => {
    mockApi({ ...ROUTES, "POST /repos/r1/conventions/skills": { status: 422, body: { error: { code: "conventions_invalid_candidates", message: "Pick accepted ones" } } } });
    const { onCreated } = open();
    await screen.findByRole("dialog");
    fireEvent.change(name(), { target: { value: "keep-me" } });
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    // the message of the error code (not the raw server text) is shown, nothing is lost
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer accepted");
    expect(name().value).toBe("keep-me");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("Esc closes an untouched modal at once; after an edit it asks 'Discard changes?' and Keep editing / Discard behave", async () => {
    mockApi(ROUTES);
    const untouched = open();
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    // nothing to lose → closes without a prompt
    expect(untouched.onClose).toHaveBeenCalledTimes(1);
    cleanup();

    const edited = open();
    await screen.findByRole("dialog");
    fireEvent.change(body(), { target: { value: "# edited" } });
    fireEvent.keyDown(document, { key: "Escape" });
    // an edit is protected: the prompt shows and nothing closes
    expect(screen.getByText("Discard changes?")).toBeInTheDocument();
    expect(edited.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Discard changes?")).not.toBeInTheDocument();
    expect(body().value).toBe("# edited");
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(edited.onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps Tab inside the dialog (wraps last → first, first → last with Shift) and returns focus to the trigger on close", async () => {
    mockApi(ROUTES);
    const { onReturnFocus } = open();
    const dialog = await screen.findByRole("dialog");
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select, textarea"));
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    // Tab on the last control wraps to the first
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    // Shift+Tab on the first wraps to the last
    expect(last).toHaveFocus();
    cleanup();
    // closing hands focus back to the "Create skill" button of the page
    expect(onReturnFocus).toHaveBeenCalled();
  });
});

describe("CreateSkillModal — review fixes", () => {
  it("shows the 'Off by default' hint above the Enabled toggle (AC-41)", async () => {
    mockApi(ROUTES);
    open();
    await screen.findByRole("dialog");
    const hint = screen.getByText(/Off by default/);
    const toggle = screen.getByRole("switch");
    // the hint precedes the control in reading order
    expect(hint.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("changing only the checkboxes counts as an edit: Esc asks 'Discard changes?' (AC-53)", async () => {
    mockApi(ROUTES);
    const { onClose } = open();
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("checkbox", { name: /Name tests/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    // a changed selection is protected from an accidental close
    expect(screen.getByText("Discard changes?")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    [500, "internal_error", "The skill was not created. Try again."],
    [429, "rate_limited", "Too many requests. Wait a minute and try again."],
  ])("a failed create (%s %s) shows our own message and never the raw server text", async (status, code, message) => {
    mockApi({ ...ROUTES, "POST /repos/r1/conventions/skills": { status, body: { error: { code, message: "SQL syntax error near 'x'" } } } });
    open();
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    const alert = await screen.findByRole("alert");
    // unknown codes fall back to the generic text; internals are not shown
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent("SQL syntax");
  });
});
