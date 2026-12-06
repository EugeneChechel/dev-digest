"use client";

import { useTranslations } from "next-intl";
import { SECTION_DOM_PREFIX, SECTION_IDS, type SectionId } from "../../constants";
import { useActiveSection } from "./use-active-section";

/** "On this page" landmark: one link per section; the link of the section in view has `aria-current`. */
export function OnThisPage() {
  const t = useTranslations("onboarding");
  const active = useActiveSection();

  const go = (e: React.MouseEvent, id: SectionId) => {
    e.preventDefault();
    const el = document.getElementById(`${SECTION_DOM_PREFIX}${id}`);
    if (!el) return;
    el.scrollIntoView?.({ behavior: "smooth", block: "start" });
    const heading = el.querySelector<HTMLElement>("h2 button");
    heading?.focus();
  };

  return (
    <nav aria-label={t("onThisPage")} className="sticky top-4 text-sm">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
        {t("onThisPage")}
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {SECTION_IDS.map((id) => (
          <li key={id}>
            <a
              href={`#${SECTION_DOM_PREFIX}${id}`}
              onClick={(e) => go(e, id)}
              aria-current={active === id ? "location" : undefined}
              className={`block rounded px-2 py-1 hover:bg-bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                active === id ? "font-semibold text-text-primary" : "text-text-secondary"
              }`}
            >
              {t(`sections.${id}`)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
