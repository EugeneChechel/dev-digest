"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import { SECTION_DOM_PREFIX, type SectionId } from "../../constants";

/** One collapsible tour section. The heading is a button with `aria-expanded`; expanded on load. */
export function TourSection({
  id,
  title,
  children,
}: {
  id: SectionId;
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(true);
  const domId = `${SECTION_DOM_PREFIX}${id}`;
  const bodyId = `${domId}-body`;
  return (
    <section
      id={domId}
      aria-labelledby={`${domId}-heading`}
      className="scroll-mt-4 rounded-lg border border-border bg-bg-surface"
    >
      <h2 id={`${domId}-heading`} className="m-0 text-base font-semibold text-text-primary">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-lg px-4 py-3 text-left font-semibold text-text-primary hover:bg-bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {open ? <Icon.ChevronDown size={14} /> : <Icon.ChevronRight size={14} />}
          {title}
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="px-4 pb-4">
        {children}
      </div>
    </section>
  );
}
