import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import common from "../../../../../../../../messages/en/common.json";

const h = vi.hoisted(() => ({ reviews: undefined as unknown }));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: () => ({ data: h.reviews }) }));
// The brief block has its own tests (BriefCard); here only its place relative to the banner matters.
vi.mock("../PrBrief", () => ({ PrBrief: () => <section aria-label="brief block" /> }));

import { OverviewTab } from "./OverviewTab";

afterEach(cleanup);

const finding = (severity: string, dismissed_at: string | null = null) => ({ severity, dismissed_at });

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" now={new Date()} timeZone="UTC" messages={{ prReview, common }}>
      <OverviewTab prBody={null} prId="pr-1" repoId="r1" repoFullName="acme/api" baseRef="main" />
    </NextIntlClientProvider>,
  );
}

describe("OverviewTab verdict banner", () => {
  it("shows the latest review's verdict and score above the brief block, counting only active blockers", () => {
    h.reviews = [
      {
        verdict: "request_changes",
        score: 42,
        agent_name: "Security Reviewer",
        findings: [finding("CRITICAL"), finding("CRITICAL", "2026-01-01"), finding("WARNING")],
      },
      { verdict: "approve", score: 99, agent_name: "Old", findings: [] },
    ];
    renderTab();

    const banner = screen.getByText("Request changes");
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(/3 findings · 1 blockers/)).toBeInTheDocument();
    expect(screen.queryByText("Approve")).not.toBeInTheDocument();
    const brief = screen.getByLabelText("brief block");
    expect(banner.compareDocumentPosition(brief) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no banner for a PR without reviews", () => {
    h.reviews = [];
    renderTab();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.queryByText(/blockers/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("brief block")).toBeInTheDocument();
  });
});
