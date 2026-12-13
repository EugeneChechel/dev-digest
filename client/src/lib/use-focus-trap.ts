/* use-focus-trap — keeps Tab inside the dialog that contains `anchorRef`, calls `onEscape`
   on Esc, and calls `onReturnFocus` when the dialog unmounts (SPEC-20 AC-54).
   The vendored Modal has no focus management, so every modal that needs it uses this hook
   (CreateSkillModal, EvalCaseModal, CompareModal). */
import React from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useFocusTrap(
  anchorRef: React.RefObject<HTMLElement | null>,
  onReturnFocus: (() => void) | undefined,
  onEscape: () => void,
) {
  const escapeRef = React.useRef(onEscape);
  escapeRef.current = onEscape;
  const returnRef = React.useRef(onReturnFocus);
  returnRef.current = onReturnFocus;

  React.useEffect(() => {
    const dialog = anchorRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    const items = () => (dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)) : []);
    // Move focus into the dialog (first field, not the close button).
    (items().find((el) => el.tagName === "INPUT") ?? items()[0])?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        escapeRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const list = items();
      if (list.length === 0) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      returnRef.current?.();
    };
  }, [anchorRef]);
}
