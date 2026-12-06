/* ReadingPathCard (SPEC-16 AC-46, AC-47, AC-48): API order numbered from 1, why-or-reason line, GitHub links at the SHA. */
import { describe, it, expect } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { tourFixture } from "@/test/onboarding-harness";
import { ReadingPathCard } from "./ReadingPathCard";

const items = tourFixture().guided_reading;

describe("ReadingPathCard", () => {
  it("numbers files from 1 in API order; 'why' wins, otherwise the factual reason; links open GitHub at the sha in a new tab", () => {
    renderIntl(<ReadingPathCard items={items} fullName="acme/payments-api" sha="abc1234def5678" rankSignal="import_graph" />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent?.match(/^\d+\./)?.[0])).toEqual(["1.", "2."]);
    expect(within(rows[0]!).getByText("#1 by import rank · imported by 12 files")).toBeInTheDocument(); // why: null
    expect(within(rows[1]!).getByText("Wires the db")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText(/by import rank/)).not.toBeInTheDocument();

    const a = screen.getByRole("link", { name: "src/a.ts" });
    expect(a).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/abc1234def5678/src/a.ts");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("without the repo name there are no links; an empty path says so", () => {
    const { unmount } = renderIntl(<ReadingPathCard items={items} fullName={null} sha="abc" rankSignal="import_graph" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    unmount();
    renderIntl(<ReadingPathCard items={[]} fullName="a/b" sha="abc" rankSignal="import_graph" />);
    expect(screen.getByText("No reading path was found.")).toBeInTheDocument();
  });
});
