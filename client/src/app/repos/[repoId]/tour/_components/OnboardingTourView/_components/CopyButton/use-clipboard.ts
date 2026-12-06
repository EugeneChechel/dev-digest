"use client";

import React from "react";
import { COPIED_FEEDBACK_MS } from "../../constants";

export type ClipboardState = "idle" | "copied" | "failed";

/** Copies text on demand; the state returns to `idle` after COPIED_FEEDBACK_MS. */
export function useClipboard() {
  const [state, setState] = React.useState<ClipboardState>("idle");
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = React.useCallback(async (text: string) => {
    let next: ClipboardState = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "failed";
    }
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_FEEDBACK_MS);
  }, []);

  return { state, copy };
}
