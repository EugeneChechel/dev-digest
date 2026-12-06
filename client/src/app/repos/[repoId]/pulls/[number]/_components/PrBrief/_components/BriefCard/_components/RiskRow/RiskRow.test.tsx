import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { renderBrief } from "@/test/brief-harness";
import { RiskRow } from "./RiskRow";

afterEach(cleanup);

const RISK = {
  kind: "security" as const,
  title: "Hardcoded Stripe key",
  explanation: "A live key is committed in config.",
  severity: "high" as const,
  file_refs: ["src/config.ts", "docs/blast-only.md"],
};

function renderRow() {
  const onOpenFile = vi.fn();
  renderBrief(
    <ul>
      <RiskRow risk={RISK} isPrFile={(p) => p === "src/config.ts"} onOpenFile={onOpenFile} />
    </ul>,
  );
  return onOpenFile;
}

describe("RiskRow", () => {
  it("expands on activation (aria-expanded) to the explanation and all paths as buttons", () => {
    renderRow();
    const row = screen.getByRole("button", { name: /Hardcoded Stripe key/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(RISK.explanation)).not.toBeInTheDocument();

    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(RISK.explanation)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/config.ts" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "docs/blast-only.md" })).toBeInTheDocument();
  });

  it("opens a PR file, but for a file outside the PR only says so and does not navigate", () => {
    const onOpenFile = renderRow();
    fireEvent.click(screen.getByRole("button", { name: /Hardcoded Stripe key/ }));

    fireEvent.click(screen.getByRole("button", { name: "docs/blast-only.md" }));
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "src/config.ts" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/config.ts");
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });
});
