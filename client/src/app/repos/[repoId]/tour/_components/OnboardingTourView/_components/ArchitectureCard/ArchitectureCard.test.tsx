/* ArchitectureCard (SPEC-16 AC-39, AC-40): the text list of components and connections is always there,
   with or without a drawable diagram. The renderer itself is covered in components/mermaid-diagram. */
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { tourFixture } from "@/test/onboarding-harness";
import { ArchitectureCard } from "./ArchitectureCard";

// A diagram that cannot be rendered: MermaidDiagram yields nothing.
vi.mock("@/components/mermaid-diagram", () => ({ MermaidDiagram: () => null }));

describe("ArchitectureCard", () => {
  it("when the diagram renders nothing, components and connections are still listed as text", () => {
    renderIntl(<ArchitectureCard architecture={tourFixture().architecture_overview} />);
    expect(screen.getByText("db")).toBeInTheDocument();
    expect(screen.getByText("src → db")).toBeInTheDocument();
  });

  it("with no diagram text it says so instead of drawing, and keeps the lists", () => {
    renderIntl(<ArchitectureCard architecture={{ ...tourFixture().architecture_overview, diagram: "" }} />);
    expect(screen.getByText("Not enough structure to draw a diagram.")).toBeInTheDocument();
    expect(screen.getByText("src → db")).toBeInTheDocument();
  });
});
