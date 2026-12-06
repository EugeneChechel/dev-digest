import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import type { PrBriefRecord } from "@devdigest/shared";
import { apiError, briefFixture, renderBrief } from "@/test/brief-harness";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/repos/r1/pulls/482",
  useSearchParams: () => new URLSearchParams("tab=overview"),
}));

import { BriefCard } from "./BriefCard";

interface Reply {
  status?: number;
  body?: unknown;
}
type Handler = () => Reply | Promise<Reply>;

/** Fetch boundary: `"METHOD /path"` → reply (or promise of one). Unknown routes answer 404. */
function stubApi(routes: Record<string, Handler>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`;
      calls.push(key);
      const r = (await routes[key]?.()) ?? { status: 404, body: { error: { code: "not_found", message: "no route" } } };
      return new Response(JSON.stringify(r.body ?? null), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return { count: (key: string) => calls.filter((c) => c === key).length };
}

const GET = "GET /pulls/pr-1/brief";
const POST = "POST /pulls/pr-1/brief";
const DETAIL = "GET /pulls/pr-1";
const detail = () => ({ body: { files: [{ path: "src/config.ts" }, { path: "src/middleware/ratelimit.ts" }] } });
const stored = (b: PrBriefRecord | null) => ({ body: { brief: b } });

function deferred() {
  let resolve!: (r: Reply) => void;
  const promise = new Promise<Reply>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BriefCard generation", () => {
  it("offers Generate while nothing is stored, posts once, announces it and shows the result without reload", async () => {
    const post = deferred();
    const api = stubApi({ [GET]: () => stored(null), [DETAIL]: detail, [POST]: () => post.promise });
    renderBrief(<BriefCard prId="pr-1" />);

    const generate = await screen.findByRole("button", { name: "Generate brief" });
    expect(screen.getByText(/A short summary of what this PR changes/)).toBeInTheDocument();
    expect(api.count(POST)).toBe(0);

    fireEvent.click(generate);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Generating the brief…"));
    // S18 AC-4: the button stays, disabled and labelled "Generating…"; AC-37: the skeleton is hidden from AT.
    const busy = screen.getByRole("button", { name: "Generating…" });
    expect(busy).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Generate brief" })).not.toBeInTheDocument();
    const skeleton = document.querySelector('div[aria-hidden="true"]');
    expect(skeleton).not.toBeNull();
    expect(skeleton!.children).toHaveLength(3);
    expect(api.count(POST)).toBe(1);

    post.resolve(stored(briefFixture()));
    expect(await screen.findByText("Adds rate limiting to public endpoints.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Brief generated.");
    expect(api.count(POST)).toBe(1);
  });

  it("keeps the previous brief and disables refresh while regenerating, then shows the failure under it", async () => {
    const post = deferred();
    stubApi({ [GET]: () => stored(briefFixture()), [DETAIL]: detail, [POST]: () => post.promise });
    renderBrief(<BriefCard prId="pr-1" />);

    const refresh = await screen.findByRole("button", { name: "Regenerate brief" });
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh).toBeDisabled());
    // S18 AC-4: visible "Generating…" next to the icon; the accessible name matches the visible text.
    expect(refresh).toHaveTextContent("Generating…");
    expect(refresh).toHaveAccessibleName("Generating…");
    expect(screen.getByText("Adds rate limiting to public endpoints.")).toBeInTheDocument();

    post.resolve(apiError("brief_model_failed", "upstream"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The model did not answer. Try again.");
    expect(screen.getByText("Adds rate limiting to public endpoints.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Brief generation failed.");
    expect(refresh).toBeEnabled();
  });

  it("shows the no_api_key message with the provider and a Settings link, and the rate-limit message for 429", async () => {
    let reply: Reply = apiError("no_api_key", "No key", 400, { provider: "anthropic" });
    stubApi({ [GET]: () => stored(null), [DETAIL]: detail, [POST]: () => reply });
    renderBrief(<BriefCard prId="pr-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Add a anthropic API key in Settings.");
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings");

    reply = apiError("rate_limited", "slow", 429);
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Too many requests. Wait a minute and try again."));
  });
});

describe("BriefCard stored brief", () => {
  it("shows summary, risks and numbered focus items from GET without a POST; a focus item pushes the deep link (Back-safe)", async () => {
    const api = stubApi({ [GET]: () => stored(briefFixture()), [DETAIL]: detail });
    renderBrief(<BriefCard prId="pr-1" />);

    expect(await screen.findByText("Adds rate limiting to public endpoints.")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe key")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem").filter((li) => li.closest("ol"));
    expect(items.map((li) => li.textContent)).toEqual([
      "src/config.ts:12 — secret literal",
      "src/middleware/ratelimit.ts:3 — window logic",
    ]);

    fireEvent.click(screen.getByRole("button", { name: /src\/config\.ts:12/ }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    const url = new URL(nav.push.mock.calls[0]![0] as string, "http://h");
    expect(url.pathname).toBe("/repos/r1/pulls/482");
    expect([url.searchParams.get("tab"), url.searchParams.get("file"), url.searchParams.get("line")]).toEqual(["diff", "src/config.ts", "12"]);
    // push (not replace) keeps the Overview entry in history so Back returns to it (AC-25).
    expect(nav.replace).not.toHaveBeenCalled();
    expect(api.count(POST)).toBe(0);
  });

  it("names empty sections, missing inputs with hints, model/cost/time, trimming and removed items", async () => {
    stubApi({
      [GET]: () =>
        stored(
          briefFixture({
            risks: [],
            review_focus: [],
            inputs: [
              { name: "intent", status: "missing", reason: "not_derived", note: null },
              { name: "linked_issue", status: "missing", reason: "github_unavailable", note: null },
            ],
            metadata: { truncated: true, dropped: { risks: 1, review_focus: 2 } },
          }),
        ),
      [DETAIL]: detail,
    });
    renderBrief(<BriefCard prId="pr-1" />);

    expect(await screen.findByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No review focus items.")).toBeInTheDocument();
    expect(screen.getByText("Generated without:")).toBeInTheDocument();
    expect(screen.getByText("Intent (not derived)")).toBeInTheDocument();
    expect(screen.getByText("Derive intent in the INTENT card, then regenerate.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a GitHub token in Settings." })).toHaveAttribute("href", "/settings");
    expect(screen.getByText("Generated with claude-test · $0.0123 · 1 hour ago")).toBeInTheDocument();
    expect(screen.getByText("Input trimmed to fit the budget.")).toBeInTheDocument();
    expect(screen.getByText("3 items removed: not in this PR.")).toBeInTheDocument();
  });

  it("says `cost unknown` for a null price and shows the stale badge with a Regenerate button", async () => {
    stubApi({
      [GET]: () => stored(briefFixture({ metadata: { cost_usd: null, stale: true, stale_reasons: ["head_moved"] } })),
      [DETAIL]: detail,
    });
    renderBrief(<BriefCard prId="pr-1" />);

    expect(await screen.findByText("Out of date — new commits since this brief")).toBeInTheDocument();
    expect(screen.getByText(/cost unknown/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Regenerate brief/ }).length).toBeGreaterThanOrEqual(2);
  });

  it("shows `Generating…` on only one button while regenerating a stale brief", async () => {
    const post = deferred();
    stubApi({
      [GET]: () => stored(briefFixture({ metadata: { stale: true, stale_reasons: ["head_moved"] } })),
      [DETAIL]: detail,
      [POST]: () => post.promise,
    });
    renderBrief(<BriefCard prId="pr-1" />);

    const buttons = await screen.findAllByRole("button", { name: /Regenerate brief/ });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Generating…" })).toHaveLength(1));
    expect(screen.getAllByText("Generating…")).toHaveLength(1);
  });

  it("shows a load error with Retry that refetches", async () => {
    let fail = true;
    stubApi({ [GET]: () => (fail ? apiError("boom", "down", 500) : stored(briefFixture())), [DETAIL]: detail });
    renderBrief(<BriefCard prId="pr-1" />);

    expect(await screen.findByText("Couldn't load the brief.")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Adds rate limiting to public endpoints.")).toBeInTheDocument();
  });
});
