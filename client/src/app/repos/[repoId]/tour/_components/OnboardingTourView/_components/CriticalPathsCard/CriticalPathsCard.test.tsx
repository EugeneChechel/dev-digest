/* CriticalPathsCard (SPEC-16 AC-41, AC-42): path, factual reason per kind, optional model line. */
import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { CriticalPathsCard } from "./CriticalPathsCard";

describe("CriticalPathsCard", () => {
  it("shows the factual reason for every kind and the model line only when present", () => {
    renderIntl(
      <CriticalPathsCard
        fullName="acme/payments-api"
        sha="abc1234"
        items={[
          { path: "src/api.ts", kind: "endpoint", reason: { endpoints: 3, crons: 0, imports: 1, imported_by: 12 }, note: "Serves the API" },
          { path: "src/job.ts", kind: "cron", reason: { endpoints: 0, crons: 1, imports: 0, imported_by: 1 }, note: null },
          { path: "src/main.ts", kind: "entry_point", reason: { endpoints: 0, crons: 0, imports: 2, imported_by: 0 }, note: null },
        ]}
      />,
    );
    expect(screen.getByText("3 endpoints · imported by 12 files")).toBeInTheDocument();
    expect(screen.getByText("1 cron job · imported by 1 file")).toBeInTheDocument();
    expect(screen.getByText("Entry point · imports 2 files · imported by 0 files")).toBeInTheDocument();
    expect(screen.getByText("Serves the API")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Open / })).toHaveLength(3);
  });

  it("no items: explicit empty text", () => {
    renderIntl(<CriticalPathsCard items={[]} fullName={null} sha="x" />);
    expect(screen.getByText("No critical paths were found.")).toBeInTheDocument();
  });
});
