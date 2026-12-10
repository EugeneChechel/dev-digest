/* Conventions page — states, scan, polling, errors by code, decisions, bulk, and the path to a skill
   (SPEC-20 AC-3…AC-15, AC-21…AC-37, AC-50). Fetch is the mocked boundary, AppShell a stand-in.
   fireEvent: user-event is not installed in client/. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { candidate, mockApi, renderConventions, REPO, responseFixture, scanFixture } from "@/test/conventions-harness";
import { ConventionsView } from "./ConventionsView";

vi.mock("next/navigation", () => ({
  usePathname: () => "/repos/r1/conventions",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const GET = "GET /repos/r1/conventions/candidates";
const EXTRACT = "POST /repos/r1/conventions/extract";
const base = { "GET /repos": { body: [REPO] }, "GET /skills": { body: [] } };
const error = (status: number, code: string, details?: unknown) => ({
  status,
  body: { error: { code, message: code, details } },
});

const three = () => [
  candidate({ id: "a", rule: "Use strict TypeScript", confidence: 0.9 }),
  candidate({ id: "b", rule: "Name tests *.test.ts", confidence: 0.8 }),
  candidate({ id: "c", rule: "Prefer named exports", confidence: 0.7 }),
];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ConventionsView — states", () => {
  it("never scanned: empty state; Run extraction posts ONCE, then the candidates, counter and Re-scan appear and the count is announced", async () => {
    let scanned = false;
    const api = mockApi({
      ...base,
      [GET]: () => ({ body: scanned ? responseFixture({ candidates: three() }) : responseFixture({ scan: null }) }),
      [EXTRACT]: () => {
        scanned = true;
        return { body: responseFixture({ candidates: three() }) };
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    expect(await screen.findByText("No conventions extracted yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    // the cards arrive with the counter
    expect(await screen.findByText("Use strict TypeScript")).toBeInTheDocument();
    expect(screen.getAllByTestId("convention-card")).toHaveLength(3);
    expect(screen.getByText("0 of 3 accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-scan" })).toBeInTheDocument();
    // one POST per activation, and the result is announced politely
    expect(api.count("POST", "/repos/r1/conventions/extract")).toBe(1);
    expect(screen.getAllByRole("status").some((el) => el.textContent === "3 candidates found")).toBe(true);
  });

  it.each([
    ["no_api_key", 400, { provider: "openai" }, "No API key for openai."],
    ["conventions_clone_unavailable", 409, undefined, "The repo is not cloned yet. Sync it, then run extraction again."],
    ["conventions_no_samples", 422, undefined, /No files to analyse/],
    ["conventions_model_failed", 502, undefined, "The model did not answer. Try again."],
    ["conventions_model_output_invalid", 502, undefined, "The model returned an unusable answer. Try again."],
  ])("a %s answer shows its own message in an alert with Retry, and keeps the page usable", async (code, status, details, message) => {
    mockApi({ ...base, [GET]: { body: responseFixture({ scan: null }) }, [EXTRACT]: error(status, code, details) });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    const alert = await screen.findByRole("alert");
    // the message is specific to the cause, not a generic failure
    expect(within(alert).getByText(message)).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeEnabled();
    if (code === "no_api_key") expect(within(alert).getByRole("link", { name: /API Keys/ })).toHaveAttribute("href", "/settings/api-keys");
  });

  it("a rate-limit answer (429, no scan code) is explained, and a failed re-scan keeps the earlier candidates on screen", async () => {
    mockApi({ ...base, [GET]: { body: responseFixture({ candidates: three() }) }, [EXTRACT]: { status: 429, body: { error: { code: "rate_limited", message: "slow down" } } } });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    // the cause is the rate limit, and nothing already extracted disappears
    expect(within(await screen.findByRole("alert")).getByText("Too many scans. Wait a minute and try again.")).toBeInTheDocument();
    expect(screen.getAllByTestId("convention-card")).toHaveLength(3);
  });

  it("a failed request is still shown when the server clock is ahead of the browser's (scans are compared by id, not by time)", async () => {
    mockApi({
      ...base,
      [GET]: { body: responseFixture({ scan: scanFixture({ started_at: "2099-01-01T00:00:00Z" }), candidates: three() }) },
      [EXTRACT]: error(502, "conventions_model_failed"),
    });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    // the latest scan has the same id as before the request, so it is not a newer scan
    expect(within(await screen.findByRole("alert")).getByText("The model did not answer. Try again.")).toBeInTheDocument();
  });

  it("a running scan shows the banner with Re-scan disabled and polls every 5 s until it is done, then announces the result", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let done = false;
    const api = mockApi({
      ...base,
      [GET]: () => ({
        body: done
          ? responseFixture({ candidates: three() })
          : responseFixture({ scan: scanFixture({ status: "running", finished_at: null, sha: null }), candidates: [] }),
      }),
    });
    renderConventions(<ConventionsView repoId="r1" />);
    expect(await screen.findByText(/A scan of this repo is running/)).toBeInTheDocument();
    // while running the button cannot start a second scan
    expect(screen.getByRole("button", { name: "Scanning…" })).toBeDisabled();
    const before = api.count("GET", "/repos/r1/conventions/candidates");
    done = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    // the next poll picks the result up and the banner goes away
    expect(await screen.findByText("Use strict TypeScript")).toBeInTheDocument();
    expect(api.count("GET", "/repos/r1/conventions/candidates")).toBeGreaterThan(before);
    expect(screen.queryByText(/A scan of this repo is running/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("status").some((el) => el.textContent === "3 candidates found")).toBe(true);
  });

  it("shows the stale, degraded-index and dropped notices when the stored scan carries them", async () => {
    mockApi({
      ...base,
      [GET]: {
        body: responseFixture({
          stale: true,
          scan: scanFixture({ index_status: "partial", dropped: { ...scanFixture().dropped, secret_like: 2, duplicate: 1 } }),
          candidates: three(),
        }),
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    // the repo moved on since the scan
    expect(await screen.findByText("Repo changed since the last scan")).toBeInTheDocument();
    expect(screen.getByText("The repo index is partial")).toBeInTheDocument();
    // the dropped summary breaks down per reason
    expect(screen.getByText("3 dropped as ungrounded")).toBeInTheDocument();
    expect(screen.getByText("2 looked like a secret")).toBeInTheDocument();
  });

  it("an unknown repo (404) shows the 'no repo' empty state and a load failure offers Retry that refetches", async () => {
    mockApi({ ...base, [GET]: error(404, "not_found") });
    renderConventions(<ConventionsView repoId="r1" />);
    // 404 is not a retryable error
    expect(await screen.findByText("No repo selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    cleanup();

    let fail = true;
    const api = mockApi({ ...base, [GET]: () => (fail ? error(500, "boom") : { body: responseFixture({ candidates: three() }) }) });
    renderConventions(<ConventionsView repoId="r1" />);
    expect(await screen.findByText("Could not load conventions.")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    // Retry loads the list
    expect(await screen.findByText("Use strict TypeScript")).toBeInTheDocument();
    expect(api.count("GET", "/repos/r1/conventions/candidates")).toBe(2);
  });
});

describe("ConventionsView — decisions and the path to a skill", () => {
  it("accepting a card patches it, updates the counter and enables Create skill; a 404 (candidate replaced) shows a notice", async () => {
    const list = three();
    const api = mockApi({
      ...base,
      [GET]: () => ({ body: responseFixture({ candidates: list }) }),
      "PATCH /repos/r1/conventions/candidates/a": (b) => ({
        body: Object.assign(list[0]!, { status: (b as { status: string }).status, accepted: true }),
      }),
      "PATCH /repos/r1/conventions/candidates/b": error(404, "not_found"),
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Use strict TypeScript");
    // nothing accepted yet → no skill can be created
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
    const card = (rule: string) => screen.getByText(rule).closest("article")!;
    fireEvent.click(within(card("Use strict TypeScript")).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("1 of 3 accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeEnabled();
    expect(api.count("PATCH", "/repos/r1/conventions/candidates/a")).toBe(1);

    fireEvent.click(within(card("Name tests *.test.ts")).getByRole("button", { name: "Accept" }));
    // the candidate no longer exists after a newer scan
    expect(await screen.findByText("This candidate was replaced by a new scan.")).toBeInTheDocument();
  });

  it("bulk: Accept all posts the action once; once nothing is pending, Deselect all resets; the filter narrows the list and the counter", async () => {
    let list = three();
    const api = mockApi({
      ...base,
      [GET]: () => ({ body: responseFixture({ candidates: list }) }),
      "POST /repos/r1/conventions/candidates/bulk": (b) => {
        const action = (b as { action: string }).action;
        list = list.map((c) => ({ ...c, status: action === "accept_pending" ? "accepted" : "pending", accepted: action === "accept_pending" }));
        return { body: responseFixture({ candidates: list }) };
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all (3)" }));
    expect(await screen.findByText("3 of 3 accepted")).toBeInTheDocument();
    // with nothing pending the decide buttons give way to Deselect all
    expect(screen.queryByRole("button", { name: /Accept all/ })).not.toBeInTheDocument();
    expect(api.count("POST", "/repos/r1/conventions/candidates/bulk")).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /^Pending/ }));
    // a filter with no matches says so
    expect(screen.getByText("No candidates in this filter.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));
    expect(await screen.findByText("0 of 3 accepted")).toBeInTheDocument();
    expect(screen.getAllByTestId("convention-card")).toHaveLength(3);
  });

  it("the whole path: accept two, reject one, Create skill lists only the accepted, posts them, and toasts links to the skill and to agents", async () => {
    const list = three();
    let posted: { candidate_ids: string[]; name: string; enabled: boolean } | undefined;
    mockApi({
      ...base,
      [GET]: () => ({ body: responseFixture({ candidates: list }) }),
      // the server keeps the decision: the re-read after each decision returns it
      "PATCH /repos/r1/conventions/candidates/a": () => ({ body: Object.assign(list[0]!, { status: "accepted", accepted: true }) }),
      "PATCH /repos/r1/conventions/candidates/b": () => ({ body: Object.assign(list[1]!, { status: "accepted", accepted: true }) }),
      "PATCH /repos/r1/conventions/candidates/c": () => ({ body: Object.assign(list[2]!, { status: "rejected" }) }),
      "POST /repos/r1/conventions/skills": (b) => {
        posted = b as typeof posted;
        return { status: 201, body: { id: "sk9", name: "repo-conventions" } };
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Use strict TypeScript");
    const accept = (rule: string, name: string) =>
      fireEvent.click(within(screen.getByText(rule).closest("article")!).getByRole("button", { name }));
    accept("Use strict TypeScript", "Accept");
    await screen.findByText("1 of 3 accepted");
    accept("Name tests *.test.ts", "Accept");
    await screen.findByText("2 of 3 accepted");
    accept("Prefer named exports", "Reject");
    await waitFor(() => expect(screen.getByText("Prefer named exports").closest("article")).toHaveAttribute("data-status", "rejected"));

    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    const dialog = await screen.findByRole("dialog");
    // the modal offers only the accepted rules; the rejected one is not even a choice
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(dialog).queryByRole("checkbox", { name: /Prefer named exports/ })).not.toBeInTheDocument();
    expect((within(dialog).getByRole("textbox", { name: "Body" }) as HTMLTextAreaElement).value).not.toContain("Prefer named exports");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create skill" }));

    // the request carries the accepted ids only, disabled until the user turns it on
    await waitFor(() => expect(posted).toBeDefined());
    expect(posted).toMatchObject({ name: "repo-conventions", enabled: false, candidate_ids: ["a", "b"] });
    // the modal closes and the toast leads on to the skill and to linking an agent
    expect(await screen.findByText("Skill repo-conventions created")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open skill" })).toHaveAttribute("href", "/skills/sk9");
    expect(screen.getByRole("link", { name: "Link to an agent" })).toHaveAttribute("href", "/agents");
  });
});

const RUNNING = () => scanFixture({ status: "running", finished_at: null, sha: null });
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const card = (rule: string) => screen.getByText(rule).closest("article")!;

describe("ConventionsView — review fixes and gaps", () => {
  it("shows the loading skeleton until the list arrives (AC-5)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    mockApi({ ...base, [GET]: { body: responseFixture({ candidates: three() }) } });
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
      if (String(a[0]).includes("/conventions/candidates")) await gate;
      return realFetch(...a);
    });
    renderConventions(<ConventionsView repoId="r1" />);
    // while the request is open the skeleton stands in for the cards
    expect(await screen.findByTestId("conventions-skeleton")).toHaveAttribute("aria-busy", "true");
    release();
    expect(await screen.findByText("Use strict TypeScript")).toBeInTheDocument();
    expect(screen.queryByTestId("conventions-skeleton")).not.toBeInTheDocument();
  });

  it("a scan that fails while the page polls is announced with the reason (AC-59)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let failed = false;
    mockApi({
      ...base,
      [GET]: () => ({
        body: failed
          ? responseFixture({ scan: scanFixture({ status: "failed", error: "conventions_model_failed" }), candidates: three() })
          : responseFixture({ scan: RUNNING(), candidates: three() }),
      }),
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText(/A scan of this repo is running/);
    failed = true;
    await advance(5100);
    // the polite live region (role=status) carries the failure text, not only the visual banner
    await waitFor(() =>
      expect(screen.getAllByRole("status").some((el) => el.textContent === "The model did not answer. Try again.")).toBe(true),
    );
  });

  it("a failed background refetch keeps the page and an unsaved rule edit", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const api = mockApi({
      ...base,
      [GET]: () => (++n === 1 ? { body: responseFixture({ scan: RUNNING(), candidates: three() }) } : error(500, "boom")),
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Use strict TypeScript");
    fireEvent.click(within(card("Use strict TypeScript")).getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rule text" }), { target: { value: "My unsaved text" } });
    await advance(5100);
    await waitFor(() => expect(api.count("GET", "/repos/r1/conventions/candidates")).toBeGreaterThan(1));
    await advance(50);
    // the poll failed, yet the list and the typed text are still there and no full-page error replaced them
    expect(screen.queryByText("Could not load conventions.")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("convention-card")).toHaveLength(3);
    expect(screen.getByRole("textbox", { name: "Rule text" })).toHaveValue("My unsaved text");
  });

  it("conventions_scan_running is not 'Extraction failed'; the banner goes away once the other tab's scan is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let phase: "idle" | "running" | "done" = "idle";
    mockApi({
      ...base,
      [GET]: () => ({
        body:
          phase === "idle"
            ? responseFixture({ scan: null })
            : phase === "running"
              ? responseFixture({ scan: RUNNING(), candidates: [] })
              : responseFixture({ candidates: three() }),
      }),
      [EXTRACT]: () => {
        phase = "running";
        return error(409, "conventions_scan_running");
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    expect(await screen.findByText(/A scan of this repo is running/)).toBeInTheDocument();
    // a scan already running elsewhere is progress, not a failure
    expect(screen.queryByText("Extraction failed")).not.toBeInTheDocument();
    phase = "done";
    await advance(5100);
    expect(await screen.findByText("Use strict TypeScript")).toBeInTheDocument();
    expect(screen.queryByText(/A scan of this repo is running/)).not.toBeInTheDocument();
    expect(screen.queryByText("Extraction failed")).not.toBeInTheDocument();
  });

  it("a poll answer that was already in flight does not overwrite a decision made meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const list = three();
    mockApi({
      ...base,
      [GET]: () => ({ body: responseFixture({ scan: RUNNING(), candidates: list }) }),
      "PATCH /repos/r1/conventions/candidates/a": () => ({ body: Object.assign(list[0]!, { status: "accepted", accepted: true }) }),
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let gets = 0;
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
      // the second candidates request (the first poll) is held open and answers with the OLD data
      if (String(a[0]).includes("/conventions/candidates") && (a[1]?.method ?? "GET") === "GET" && ++gets === 2) {
        // answered with the OLD list, delivered after the decision
        const res = await realFetch(...a);
        await gate;
        return res;
      }
      return realFetch(...a);
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Use strict TypeScript");
    await advance(5100);
    fireEvent.click(within(card("Use strict TypeScript")).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("1 of 3 accepted")).toBeInTheDocument();
    release();
    await advance(100);
    // the late, older answer must not roll the decision back
    expect(screen.getByText("1 of 3 accepted")).toBeInTheDocument();
  });

  it("after a decision the page is re-read: a cancelled poll is restarted and a scan that finished meanwhile stops the polling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const list = three();
    let serverDone = false;
    mockApi({
      ...base,
      [GET]: () => ({
        body: serverDone
          ? responseFixture({ candidates: [{ ...list[0]!, status: "accepted", accepted: true }, list[1]!, list[2]!] })
          : responseFixture({ scan: RUNNING(), candidates: list }),
      }),
      "PATCH /repos/r1/conventions/candidates/a": () => {
        serverDone = true;
        return { body: { ...list[0]!, status: "accepted", accepted: true } };
      },
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let gets = 0;
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
      if (String(a[0]).includes("/conventions/candidates") && (a[1]?.method ?? "GET") === "GET" && ++gets === 2) {
        // the first poll is answered with the OLD state (scan running) but delivered late
        const res = await realFetch(...a);
        await gate;
        return res;
      }
      return realFetch(...a);
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Use strict TypeScript");
    await advance(5100);
    fireEvent.click(within(card("Use strict TypeScript")).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("1 of 3 accepted")).toBeInTheDocument();
    release();
    await advance(100);
    // the old answer neither rolls the decision back nor keeps the page in "running"
    expect(screen.getByText("1 of 3 accepted")).toBeInTheDocument();
    expect(screen.queryByText(/A scan of this repo is running/)).not.toBeInTheDocument();
  });

  it("'The last scan found no grounded candidates' is only for a done scan", async () => {
    mockApi({ ...base, [GET]: { body: responseFixture({ scan: scanFixture({ status: "failed", error: "conventions_model_failed" }), candidates: [] }) } });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Extraction failed");
    // a failed scan found nothing because it failed, not because there was nothing
    expect(screen.queryByText("The last scan found no grounded candidates.")).not.toBeInTheDocument();
    cleanup();
    mockApi({ ...base, [GET]: { body: responseFixture({ scan: scanFixture(), candidates: [] }) } });
    renderConventions(<ConventionsView repoId="r1" />);
    expect(await screen.findByText("The last scan found no grounded candidates.")).toBeInTheDocument();
  });

  it("Deselect all is offered when some accepted rules are already in a skill, and only if at least one is not", async () => {
    const inSkill = { id: "s0", name: "old-skill" };
    const accepted = (id: string, rule: string, skill: typeof inSkill | null) =>
      candidate({ id, rule, status: "accepted", accepted: true, skill });
    const bulkRoute = "POST /repos/r1/conventions/candidates/bulk";
    const api = mockApi({
      ...base,
      [GET]: { body: responseFixture({ candidates: [accepted("a", "Rule A", null), accepted("b", "Rule B", inSkill), candidate({ id: "c", rule: "Rule C", status: "rejected" })] }) },
      [bulkRoute]: { body: responseFixture({ candidates: [] }) },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Deselect all" }));
    // the action is sent once; the skill-held rule is the server's concern
    await waitFor(() => expect(api.count("POST", "/repos/r1/conventions/candidates/bulk")).toBe(1));
    cleanup();

    mockApi({ ...base, [GET]: { body: responseFixture({ candidates: [accepted("b", "Rule B", inSkill)] }) } });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Rule B");
    // everything accepted is already in a skill: nothing to deselect
    expect(screen.queryByRole("button", { name: "Deselect all" })).not.toBeInTheDocument();
  });

  it("reopening Create skill after a skill was made checks only the candidates still in no skill (AC-55)", async () => {
    let linked = false;
    const mk = (id: string, rule: string) =>
      candidate({ id, rule, status: "accepted", accepted: true, skill: linked && id !== "d" ? { id: "sk1", name: "repo-conventions" } : null });
    mockApi({
      ...base,
      [GET]: () => ({ body: responseFixture({ candidates: [mk("a", "Rule A"), mk("b", "Rule B"), mk("d", "Rule D")] }) }),
      "POST /repos/r1/conventions/skills": () => {
        linked = true;
        return { status: 201, body: { id: "sk1", name: "repo-conventions" } };
      },
    });
    renderConventions(<ConventionsView repoId="r1" />);
    await screen.findByText("Rule A");
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Rule D/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create skill" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // wait for the refetch that shows A and B in the skill
    await waitFor(() => expect(within(card("Rule A")).getByRole("link", { name: /In skill/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    dialog = await screen.findByRole("dialog");
    // the second skill starts from what is left
    expect(within(dialog).getByRole("checkbox", { name: /Rule D/ })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /Rule A/ })).not.toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /Rule B/ })).not.toBeChecked();
  });
});
