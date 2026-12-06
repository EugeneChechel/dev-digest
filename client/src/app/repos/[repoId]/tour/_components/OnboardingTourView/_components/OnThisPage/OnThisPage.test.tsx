/* OnThisPage + TourSection (SPEC-16 AC-54, AC-55, AC-56, AC-57). IntersectionObserver is the
   browser boundary and is faked; the sections are the real TourSection. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderIntl } from "@/test/intl-harness";
import { SECTION_DOM_PREFIX, SECTION_IDS } from "../../constants";
import { TourSection } from "../TourSection";
import { OnThisPage } from "./OnThisPage";

type Callback = (entries: { target: Element; isIntersecting: boolean }[]) => void;
let trigger: Callback = () => {};

class FakeObserver {
  constructor(cb: Callback) {
    trigger = cb;
  }
  observe() {}
  disconnect() {}
}

function Page() {
  return (
    <>
      <OnThisPage />
      {SECTION_IDS.map((id) => (
        <TourSection key={id} id={id} title={`Section ${id}`}>
          <p>body of {id}</p>
        </TourSection>
      ))}
    </>
  );
}

const link = (name: string) => screen.getByRole("link", { name });

describe("OnThisPage", () => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks only the link of the section in view with aria-current (AC-54)", () => {
    renderIntl(<Page />);
    expect(link("Architecture overview")).toHaveAttribute("aria-current", "location");
    expect(link("Guided reading path")).not.toHaveAttribute("aria-current");

    act(() => trigger([{ target: document.getElementById(`${SECTION_DOM_PREFIX}reading`)!, isIntersecting: true }]));
    expect(link("Guided reading path")).toHaveAttribute("aria-current", "location");
    expect(link("Architecture overview")).not.toHaveAttribute("aria-current");
  });

  it("activating a link scrolls to the section and moves focus to its heading button (AC-55)", () => {
    renderIntl(<Page />);
    fireEvent.click(link("How to run locally"));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(screen.getByRole("button", { name: "Section run" })).toHaveFocus();
  });

  it("a section collapses and re-expands from its heading, exposing aria-expanded (AC-56, AC-57)", () => {
    renderIntl(<Page />);
    const btn = screen.getByRole("button", { name: "Section tasks" });
    expect(btn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("body of tasks")).toBeVisible();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("body of tasks")).not.toBeVisible();
    fireEvent.click(btn);
    expect(screen.getByText("body of tasks")).toBeVisible();
  });
});
