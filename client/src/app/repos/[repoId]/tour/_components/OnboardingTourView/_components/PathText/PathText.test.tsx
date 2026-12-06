/* PathText (SPEC-16 AC-52): shortened visually, full path for tooltip and assistive tech. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PathText } from "./PathText";

describe("PathText", () => {
  it("shortens a long path in the middle but keeps the full path as title and screen-reader text", () => {
    const path = "packages/payments/src/providers/stripe/webhooks/handlers/invoice-paid.handler.ts";
    render(<PathText path={path} max={30} />);
    const code = screen.getByTitle(path);
    expect(code).toHaveTextContent(path); // sr-only copy
    const visible = code.querySelector('[aria-hidden="true"]')!;
    expect(visible.textContent).toHaveLength(30);
    expect(visible.textContent).toContain("…");
    expect(visible.textContent!.startsWith("packages/")).toBe(true);
    expect(visible.textContent!.endsWith(".ts")).toBe(true);
  });

  it("a short path is shown whole", () => {
    render(<PathText path="src/a.ts" />);
    expect(screen.getByTitle("src/a.ts").querySelector('[aria-hidden="true"]')!.textContent).toBe("src/a.ts");
  });
});
