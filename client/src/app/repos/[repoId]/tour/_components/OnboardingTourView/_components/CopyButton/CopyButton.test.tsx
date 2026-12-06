/* CopyButton / use-clipboard (SPEC-16 AC-32…AC-34): success and failure feedback, announced
   politely, and back to the label after the feedback window. Only navigator.clipboard is faked. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { COPIED_FEEDBACK_MS } from "../../constants";
import { CopyButton } from "./CopyButton";

const stubClipboard = (writeText: (t: string) => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

afterEach(() => {
  vi.useRealTimers();
});

describe("CopyButton", () => {
  it("writes the text, says Copied (also in the status region) and returns to its label after the window", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    renderIntl(<CopyButton text="pnpm install" label="Copy command 1" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy command 1" }));
    });
    expect(writeText).toHaveBeenCalledWith("pnpm install");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Copied");

    await act(async () => {
      vi.advanceTimersByTime(COPIED_FEEDBACK_MS + 1);
    });
    expect(screen.getByRole("button", { name: "Copy command 1" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("a rejected clipboard write shows Couldn’t copy instead of Copied", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    renderIntl(<CopyButton text="x" label="Copy as Markdown" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy as Markdown" }));
    expect(await screen.findByRole("button", { name: "Couldn’t copy" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copied" })).not.toBeInTheDocument();
  });

  it("icon-only keeps an accessible name until feedback replaces it", async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    renderIntl(<CopyButton text="x" label="Copy command 2" ariaLabel="Copy command 2" iconOnly />);
    fireEvent.click(screen.getByRole("button", { name: "Copy command 2" }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });
});
