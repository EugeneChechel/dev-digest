// Covers:
//   - AC-1/NFR-7: the wizard opens on Target, the current step is announced, controls are native radios / checkboxes / buttons
//   - AC-3/EC-1: GitHub Actions is the only, selected, recommended target; no connected repo blocks Continue
//   - AC-4/AC-5/NFR-3: Preview lists every file, shows the selected one as text, only the workflow is editable, the visibility warning is shown
//   - AC-6/AC-8: Configure defaults (opened + synchronize on, reopened off, one trigger required, GitHub review) and the merge-gate / fork hints
//   - AC-7: changing an option regenerates the preview; an edited workflow asks for confirmation first
//   - AC-9/EC-4/NFR-2: Install sends one export on a double click, shows the PR link and the secret reminder; the zip downloads
//   - AC-10: a failed preview or export shows the API reason, keeps the input, offers retry and the zip
// fetch is the mocked boundary (no GitHub, no model); fireEvent because user-event is not installed.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { agentFixture, mockApi, previewFixture, renderCi, REPOS, WORKFLOW_PATH } from "@/test/ci-harness";
import { ExportWizard } from "./ExportWizard";

vi.mock("next/navigation", () => ({ usePathname: () => "/agents/ag1", useRouter: () => ({ push: vi.fn() }) }));

const PREVIEW = "POST /agents/ag1/export-ci/preview";
const EXPORT = "POST /agents/ag1/export-ci";
const base = { "GET /repos": { body: REPOS } };
const fail = (message: string) => ({ status: 502, body: { error: { code: "external_service_error", message } } });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const continueBtn = () => screen.getByRole("button", { name: "Continue" });
async function toPreview() {
  fireEvent.click(await screen.findByRole("radio", { name: "acme/api" }));
  fireEvent.click(continueBtn());
  await screen.findByText(/become readable to everyone/);
}
async function toInstall() {
  await toPreview();
  await waitFor(() => expect(continueBtn()).toBeEnabled());
  fireEvent.click(continueBtn()); // configure
  fireEvent.click(continueBtn()); // install
}
const mount = () => renderCi(<ExportWizard agent={agentFixture()} onClose={vi.fn()} />);

describe("ExportWizard", () => {
  it("AC-1 opens on Target with the step announced (NFR-7); AC-3 GitHub Actions is the only, recommended target", async () => {
    mockApi({ ...base });
    mount();
    // the first step is announced to assistive technology
    expect(await screen.findByText("Step 1 of 4: Target")).toBeInTheDocument();
    // GitHub Actions is selected and recommended
    expect(screen.getByRole("radio", { name: /GitHub Actions/ })).toBeChecked();
    expect(screen.getByText("recommended")).toBeInTheDocument();
    // targets without a generator (CircleCI, Jenkins, Generic CLI) are not offered at all
    for (const name of [/CircleCI/, /Jenkins/, /Generic CLI/]) expect(screen.queryByRole("radio", { name })).not.toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    // Continue waits for a repo
    expect(continueBtn()).toBeDisabled();
    fireEvent.click(await screen.findByRole("radio", { name: "acme/api" }));
    expect(continueBtn()).toBeEnabled();
  });

  it("EC-1 says there is no connected repo and keeps Continue disabled", async () => {
    mockApi({ "GET /repos": { body: [] } });
    mount();
    // the empty state with a way to add a repo
    expect(await screen.findByText(/No connected repository yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect a repository" })).toBeInTheDocument();
    // nothing to continue with
    expect(continueBtn()).toBeDisabled();
  });

  it("AC-4 lists every file, shows the selected one as text, edits only the workflow; AC-5 warns about visibility; AC-6 and AC-8 show the Configure defaults and hints; AC-7 asks before replacing an edit", async () => {
    mockApi({
      ...base,
      [PREVIEW]: (body) => ({ body: previewFixture(`# v1 triggers=${(body as { triggers: string[] }).triggers.join(",")}\n`) }),
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mount();
    await toPreview();
    // all three files are listed and the workflow is flagged editable
    for (const p of [/sec-12345678\.yaml/, /runner\.mjs/, /devdigest-review\.yml/]) expect(screen.getByRole("button", { name: p })).toBeInTheDocument();
    expect(screen.getByText("(editable)")).toBeInTheDocument();
    // a manifest is read-only text
    fireEvent.click(screen.getByRole("button", { name: /sec-12345678\.yaml/ }));
    expect(screen.getByLabelText(/Contents of \.devdigest\/agents/)).toHaveTextContent("name: Security Reviewer");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    // the runner shows its size only
    fireEvent.click(screen.getByRole("button", { name: /runner\.mjs/ }));
    expect(screen.getByText("1300000 bytes · contents not shown")).toBeInTheDocument();
    // the workflow is the one editable file
    fireEvent.click(screen.getByRole("button", { name: /devdigest-review\.yml/ }));
    fireEvent.change(screen.getByRole("textbox", { name: new RegExp(`Edit ${WORKFLOW_PATH.replace(/\./g, "\\.")}`) }), { target: { value: "# my edit\n" } });
    // Configure: defaults and hints
    await waitFor(() => expect(continueBtn()).toBeEnabled());
    fireEvent.click(continueBtn());
    expect(screen.getByRole("checkbox", { name: /^Opened/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^New commits pushed/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^Reopened/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /GitHub review/ })).toBeChecked();
    expect(screen.getByText(/required status check/)).toBeInTheDocument();
    expect(screen.getByText(/from forks are skipped and count as passed/)).toBeInTheDocument();
    // declining the confirmation keeps the option off
    fireEvent.click(screen.getByRole("checkbox", { name: /^Reopened/ }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("checkbox", { name: /^Reopened/ })).not.toBeChecked();
    // accepting it applies the option and the workflow is regenerated from the API
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Reopened/ }));
    expect(screen.getByRole("checkbox", { name: /^Reopened/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(await screen.findByRole("button", { name: /devdigest-review\.yml/ }));
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue("# v1 triggers=opened,synchronize,reopened\n"));
  });

  it("AC-6 keeps at least one trigger on", async () => {
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() } });
    mount();
    await toPreview();
    await waitFor(() => expect(continueBtn()).toBeEnabled());
    fireEvent.click(continueBtn());
    fireEvent.click(screen.getByRole("checkbox", { name: /^Opened/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^New commits pushed/ }));
    // the last trigger stays on and cannot be switched off
    expect(screen.getByRole("checkbox", { name: /^New commits pushed/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /^New commits pushed/ })).toBeDisabled();
  });

  it("AC-9 sends ONE export on a double click (EC-4), shows the PR link and the secret reminder", async () => {
    const api = mockApi({ ...base, [PREVIEW]: { body: previewFixture() }, [EXPORT]: { body: { installation: {}, pr_url: "https://github.com/acme/api/pull/9" } } });
    mount();
    await toInstall();
    // hold the export request open, as a slow GitHub would
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/export-ci") && init?.method === "POST" ? gate.then(() => inner(input, init)) : inner(input, init),
    );
    const open = screen.getByRole("button", { name: /Open a PR with these files/ });
    fireEvent.click(open);
    // while the request runs both actions are disabled, so a second click does nothing
    await waitFor(() => expect(open).toBeDisabled());
    fireEvent.click(open);
    release();
    // a link to the opened PR, on github.com
    expect(await screen.findByRole("link", { name: "View pull request" })).toHaveAttribute("href", "https://github.com/acme/api/pull/9");
    // the user is told which secret to add
    expect(screen.getByText(/Add OPENROUTER_API_KEY to the repository’s Actions secrets/)).toBeInTheDocument();
    // one request for two clicks
    expect(api.count("POST", "/agents/ag1/export-ci")).toBe(1);
  });

  it("NFR-3 renders no link for a PR URL that is not on github.com", async () => {
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() }, [EXPORT]: { body: { installation: {}, pr_url: "javascript:alert(1)" } } });
    mount();
    await toInstall();
    fireEvent.click(screen.getByRole("button", { name: /Open a PR with these files/ }));
    await screen.findByText("Pull request opened");
    // no clickable link is made from a foreign URL
    expect(screen.queryByRole("link", { name: "View pull request" })).not.toBeInTheDocument();
  });

  it("AC-9 downloads the zip and reminds about the secret", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
    // jsdom cannot navigate: record the download instead
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() }, [EXPORT]: { body: {} } });
    mount();
    await toInstall();
    fireEvent.click(screen.getByRole("button", { name: /Copy files as a zip/ }));
    // the download is confirmed and the secret reminder is shown
    expect(await screen.findByText("The zip was downloaded.")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/OPENROUTER_API_KEY/)).toBeInTheDocument();
  });

  it("AC-10 shows the API reason of a failed preview and retries it", async () => {
    let n = 0;
    mockApi({ ...base, [PREVIEW]: () => (++n === 1 ? fail("The CI runner is not built") : { body: previewFixture() }) });
    mount();
    fireEvent.click(await screen.findByRole("radio", { name: "acme/api" }));
    fireEvent.click(continueBtn());
    // the reason is shown as text
    expect(await screen.findByText(/The CI runner is not built/)).toBeInTheDocument();
    // retry loads the files
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/become readable to everyone/)).toBeInTheDocument();
  });

  it("AC-10 shows the API reason of a failed export, keeps the input, offers retry and the zip", async () => {
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() }, [EXPORT]: fail("Resource not accessible <b>x</b>") });
    mount();
    await toInstall();
    fireEvent.click(screen.getByRole("button", { name: /Open a PR with these files/ }));
    // the reason is plain text, not markup
    expect(await screen.findByText(/Resource not accessible <b>x<\/b>/)).toBeInTheDocument();
    // retry and the zip alternative are offered
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Copy files as a zip/ })).toBeEnabled();
    // the chosen repo is still in the summary
    expect(screen.getByText(/will be added to acme\/api/)).toBeInTheDocument();
  });

  it("AC-5 (CR-6) blocks Continue and explains why while the edited workflow is blank", async () => {
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() } });
    mount();
    await toPreview();
    fireEvent.click(screen.getByRole("button", { name: /devdigest-review\.yml/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  \n" } });
    // a blank workflow cannot go on to Configure
    expect(screen.getByRole("alert")).toHaveTextContent("The workflow cannot be empty.");
    expect(continueBtn()).toBeDisabled();
  });

  it("AC-9 (CR-9) stays open on Escape while an export runs, so the result is not lost", async () => {
    mockApi({ ...base, [PREVIEW]: { body: previewFixture() }, [EXPORT]: { body: { installation: {}, pr_url: "https://github.com/acme/api/pull/9" } } });
    const onClose = vi.fn();
    renderCi(<ExportWizard agent={agentFixture()} onClose={onClose} />);
    await toInstall();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/export-ci") && init?.method === "POST" ? gate.then(() => inner(input, init)) : inner(input, init),
    );
    fireEvent.click(screen.getByRole("button", { name: /Open a PR with these files/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Open a PR with these files/ })).toBeDisabled());
    fireEvent.keyDown(document, { key: "Escape" });
    // the wizard ignores the close while the request runs
    expect(onClose).not.toHaveBeenCalled();
    release();
    // and then shows the PR link
    expect(await screen.findByRole("link", { name: "View pull request" })).toBeInTheDocument();
  });
});
