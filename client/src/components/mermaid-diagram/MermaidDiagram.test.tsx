/* MermaidDiagram: strict security level (SPEC-16 AC-38) and invalid input rendering nothing (AC-40).
   The `mermaid` library is the boundary and is replaced. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(),
  render: vi.fn(),
}));
vi.mock("mermaid", () => ({ default: mermaid }));

import { MermaidDiagram } from "./MermaidDiagram";

describe("MermaidDiagram", () => {
  beforeEach(() => {
    mermaid.initialize.mockReset();
    mermaid.parse.mockReset().mockResolvedValue(true);
    mermaid.render.mockReset().mockResolvedValue({ svg: "<svg data-testid='ok'></svg>" });
  });

  it("initialises mermaid in strict mode (no scripts, no click handlers) and injects the svg", async () => {
    const { container } = render(<MermaidDiagram chart={'flowchart LR\n  a["x"]'} />);
    await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: "strict" }));
  });

  it("text that is not a diagram or does not parse renders nothing", async () => {
    mermaid.parse.mockResolvedValue(false);
    const bad = render(<MermaidDiagram chart={"flowchart LR\n  broken"} />);
    await waitFor(() => expect(mermaid.parse).toHaveBeenCalled());
    await waitFor(() => expect(bad.container).toBeEmptyDOMElement());
    expect(mermaid.render).not.toHaveBeenCalled();

    const prose = render(<MermaidDiagram chart="just some words" />);
    await waitFor(() => expect(prose.container).toBeEmptyDOMElement());
  });
});
