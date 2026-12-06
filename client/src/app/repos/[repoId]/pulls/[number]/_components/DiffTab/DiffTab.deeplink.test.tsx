import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrDetail, SmartDiff } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import common from "../../../../../../../../messages/en/common.json";

// Mock at the data-hook boundary (as DiffTab.test.tsx does).
vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: [] }),
  useFindingAction: () => ({ isPending: false, mutate: vi.fn() }),
  useReviewResultsSync: () => {},
}));
const smartData = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/lib/hooks/smart-diff", () => ({
  useSmartDiff: () => ({ data: smartData.value, isError: false }),
}));

import { DiffTab } from "./DiffTab";

// new side: 1 ctx, 2 added, 3 ctx
const PATCH = "@@ -1,2 +1,3 @@\n ctx line\n+added line\n tail line";
const FILES = [
  { path: "README.md", additions: 1, deletions: 0, patch: PATCH },
  // over the auto-expand limit → collapsed by default
  { path: "src/big.ts", additions: 500, deletions: 0, patch: PATCH },
  { path: "src/a.ts", additions: 1, deletions: 0, patch: PATCH },
];
const PR = { files: FILES, files_count: 3, head_sha: "abc" } as unknown as PrDetail;

const sf = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] });
const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/a.ts"), sf("src/big.ts")] },
    { role: "tests", files: [] },
    { role: "wiring", files: [] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [] },
  ],
  split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
};

type Focus = { file: string; line: number | null };

function tree(focus: Focus | null) {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview, shell, common }}>
      <DiffTab prId="pr1" pr={PR} repoFullName="acme/api" focus={focus} />
    </NextIntlClientProvider>
  );
}

const scroll = vi.fn();
beforeEach(() => {
  smartData.value = SMART;
  scroll.mockReset();
  // jsdom has no scrollIntoView; FileCard calls it with optional chaining.
  Element.prototype.scrollIntoView = scroll;
});
afterEach(cleanup);

const target = () => screen.queryByRole("group", { name: "Review focus line" });

describe("DiffTab deep link", () => {
  it("expands a collapsed docs group, highlights and focuses the line, and does not re-scroll on a re-render with the same target", () => {
    const { rerender } = render(tree({ file: "README.md", line: 2 }));

    const line = target();
    expect(line).toBeInTheDocument();
    expect(line).toHaveTextContent("added line");
    expect(line).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);

    rerender(tree({ file: "README.md", line: 2 }));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("expands a large collapsed file card", () => {
    render(tree({ file: "src/big.ts", line: 3 }));
    expect(target()).toHaveTextContent("tail line");
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("still lands on the line in Original order", () => {
    render(tree({ file: "README.md", line: 2 }));
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    // the flat list mounts fresh cards; the target is still opened, highlighted and focused
    expect(target()).toHaveTextContent("added line");
    expect(target()).toHaveFocus();
  });

  it("scrolls to the file header and names the missing line when the line is not in the diff", () => {
    render(tree({ file: "src/a.ts", line: 99 }));
    expect(screen.getByText("Line 99 is not in the current diff.")).toBeInTheDocument();
    expect(target()).not.toBeInTheDocument();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("says the file is not in this PR's diff for an unknown file and shows nothing for no target", () => {
    const { rerender } = render(tree({ file: "src/nope.ts", line: 1 }));
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
    rerender(tree(null));
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });
});
