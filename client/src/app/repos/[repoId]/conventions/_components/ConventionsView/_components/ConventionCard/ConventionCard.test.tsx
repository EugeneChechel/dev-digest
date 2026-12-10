/* ConventionCard — decisions, inline rule edit, evidence link, plain-text rendering, a11y
   (SPEC-20 AC-16…AC-20, AC-23…AC-31, AC-57, AC-58; NFR-3). fireEvent: user-event is not installed. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import conventions from "@/../messages/en/conventions.json";
import { candidate } from "@/test/conventions-harness";
import { ConventionCard } from "./ConventionCard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(over = {}, handlers: { onDecide?: () => Promise<unknown>; onSaveRule?: () => Promise<unknown> } = {}) {
  const onDecide = vi.fn(handlers.onDecide ?? (async () => undefined));
  const onSaveRule = vi.fn(handlers.onSaveRule ?? (async () => undefined));
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions }}>
      <ConventionCard candidate={candidate(over)} fullName="acme/payments-api" gitRef="abc123" onDecide={onDecide} onSaveRule={onSaveRule} />
    </NextIntlClientProvider>,
  );
  return { onDecide, onSaveRule };
}

describe("ConventionCard", () => {
  it("shows the rule, category, evidence link pinned to the scan commit, and a confidence meter with a text value", () => {
    setup({ evidence_path: "src/a.ts", evidence_start_line: 5, evidence_end_line: 9, confidence: 0.72 });
    // the link points at the exact lines on GitHub, in a new tab
    const link = screen.getAllByRole("link", { name: /Open src\/a\.ts/ })[0]!;
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/abc123/src/a.ts#L5-L9");
    expect(link).toHaveAttribute("target", "_blank");
    // the meter exposes its value to assistive tech and in text
    expect(screen.getByRole("meter", { name: "Confidence" })).toHaveAttribute("aria-valuenow", "72");
    expect(screen.getByText("72% confidence")).toBeInTheDocument();
    expect(screen.getByText("Use strict TypeScript")).toBeInTheDocument();
  });

  it("renders model text as plain text: markup in the rule or snippet is not interpreted", () => {
    setup({ rule: "**bold** <img src=x onerror=alert(1)>", evidence_snippet: "<script>alert(1)</script>" });
    // the literal characters are shown, no element is created from them
    expect(screen.getByText("**bold** <img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("strong")).toBeNull();
  });

  it("a pending card accepts and rejects through the callback; a decided card offers Undo that returns it to pending", async () => {
    const pending = setup();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    // accept asks for status accepted
    await waitFor(() => expect(pending.onDecide).toHaveBeenCalledWith("accepted"));
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(pending.onDecide).toHaveBeenLastCalledWith("rejected"));
    cleanup();

    const decided = setup({ status: "accepted", accepted: true });
    // an accepted card shows its badge and no Accept button
    expect(screen.getByText("✓ Accepted")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo decision" }));
    await waitFor(() => expect(decided.onDecide).toHaveBeenCalledWith("pending"));
  });

  it("edits the rule inline: Ctrl+Enter saves the trimmed text, Esc cancels, and an over-long or blank rule cannot be saved", async () => {
    const { onSaveRule } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Rule text" });
    fireEvent.change(box, { target: { value: "x".repeat(501) } });
    // over the limit → Save disabled, counter shown
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("501 / 500")).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    fireEvent.change(box, { target: { value: "  Prefer named exports  " } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    // the trimmed text is saved and the editor closes
    await waitFor(() => expect(onSaveRule).toHaveBeenCalledWith("Prefer named exports"));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Rule text" })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Rule text" }), { key: "Escape" });
    // Esc closes without saving again
    expect(screen.queryByRole("textbox", { name: "Rule text" })).not.toBeInTheDocument();
    expect(onSaveRule).toHaveBeenCalledTimes(1);
  });

  it("a failed save keeps the editor and the typed text and shows an inline alert", async () => {
    setup({}, { onSaveRule: async () => Promise.reject(new Error("boom")) });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rule text" }), { target: { value: "Keep my text" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // the user does not lose the edit
    expect(await screen.findByRole("alert")).toHaveTextContent("The change was not saved. Try again.");
    expect(screen.getByRole("textbox", { name: "Rule text" })).toHaveValue("Keep my text");
  });

  it("copies the evidence snippet to the clipboard and announces it; links to the skill the candidate is in", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    setup({ skill: { id: "sk1", name: "repo-conventions" }, status: "accepted", accepted: true });
    fireEvent.click(screen.getByRole("button", { name: "Copy snippet" }));
    // the snippet text, not the rule, is copied
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('"strict": true,'));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    // the skill link goes to the skill page
    expect(within(screen.getByRole("article")).getByRole("link", { name: "In skill: repo-conventions" })).toHaveAttribute("href", "/skills/sk1");
  });
});
