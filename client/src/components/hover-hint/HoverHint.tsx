/* HoverHint — a text hint shown on pointer hover AND keyboard focus of its child
   (WCAG 1.4.13: dismissible with Esc, stays while hovered). Used for truncated text and for
   controls that are unavailable but must stay focusable (aria-disabled), where `title` alone
   would not reach keyboard users. The hint is `position: fixed`, so a clipping ancestor
   (overflow-hidden card, scroll block) does not cut it. */
"use client";

import React from "react";

export interface HoverHintProps {
  /** The hint text. */
  text: string;
  /** Exactly one element; it gets `aria-describedby` while the hint is visible. */
  children: React.ReactElement<Record<string, unknown>>;
  /** Make a non-interactive child (a cut-off label) reachable by keyboard. */
  focusable?: boolean;
  className?: string;
}

/** Gap between the child and the hint (px). */
const HINT_OFFSET = 6;

export function HoverHint({ text, children, focusable = false, className }: HoverHintProps) {
  const id = React.useId();
  const wrapRef = React.useRef<HTMLSpanElement>(null);
  const [pos, setPos] = React.useState<{ left: number; top: number } | null>(null);

  const show = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) setPos({ left: rect.left, top: rect.bottom + HINT_OFFSET });
  };
  const hide = () => setPos(null);

  const child = React.cloneElement(children, {
    ...(pos ? { "aria-describedby": id } : {}),
    ...(focusable ? { tabIndex: 0 } : {}),
  });

  return (
    <span
      ref={wrapRef}
      className={className ?? "inline-flex min-w-0 max-w-full"}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === "Escape" && pos) {
          e.stopPropagation();
          hide();
        }
      }}
    >
      {child}
      {pos && (
        <span
          role="tooltip"
          id={id}
          // fua-allow: FUA-S2 position comes from the measured rect of the child
          style={{ left: pos.left, top: pos.top }}
          className="pointer-events-none fixed z-[70] max-w-xs break-words rounded-md border border-border-strong bg-bg-elevated px-2 py-1 text-xs text-text-primary shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}

export default HoverHint;
