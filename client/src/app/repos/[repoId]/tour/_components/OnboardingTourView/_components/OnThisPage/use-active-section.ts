"use client";

import React from "react";
import { SECTION_DOM_PREFIX, SECTION_IDS, type SectionId } from "../../constants";

/** Id of the section currently in view; stays on the first one where IntersectionObserver is missing. */
export function useActiveSection(): SectionId {
  const [active, setActive] = React.useState<SectionId>(SECTION_IDS[0]);

  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<SectionId>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id.slice(SECTION_DOM_PREFIX.length) as SectionId;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        const first = SECTION_IDS.find((id) => visible.has(id));
        if (first) setActive(first);
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    for (const id of SECTION_IDS) {
      const el = document.getElementById(`${SECTION_DOM_PREFIX}${id}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  return active;
}
