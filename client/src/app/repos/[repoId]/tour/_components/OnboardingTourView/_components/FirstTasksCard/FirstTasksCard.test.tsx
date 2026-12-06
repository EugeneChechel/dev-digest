/* FirstTasksCard (SPEC-16 AC-49, AC-50, AC-51, AC-60): difficulty as text, explicit empty states. */
import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { FirstTasksCard } from "./FirstTasksCard";

describe("FirstTasksCard", () => {
  it("shows title, scope, description and the difficulty as the words Low / Medium / High", () => {
    renderIntl(
      <FirstTasksCard
        status="full"
        tasks={[
          { title: "Add a test", scope: "src/a.ts", difficulty: "Low", description: "Cover a." },
          { title: "Split b", scope: "src/b.ts", difficulty: "High", description: "Too long." },
        ]}
      />,
    );
    expect(screen.getByText("Add a test")).toBeInTheDocument();
    expect(screen.getByText("Cover a.")).toBeInTheDocument();
    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    expect(screen.getByText("Low")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("no tasks: full/partial says none suggested, skeleton says a model call is needed", () => {
    const { unmount } = renderIntl(<FirstTasksCard status="partial" tasks={[]} />);
    expect(screen.getByText("No first tasks suggested")).toBeInTheDocument();
    unmount();
    renderIntl(<FirstTasksCard status="skeleton" tasks={[]} />);
    expect(screen.getByText("First tasks need a model call")).toBeInTheDocument();
    expect(screen.queryByText("No first tasks suggested")).not.toBeInTheDocument();
  });
});
