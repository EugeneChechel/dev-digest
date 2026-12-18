/* Side-effects of the result page that are not rendering: the polite status announcement
   (SPEC-24 AC-67) and one error toast per distinct text (AC-72). */
import React from "react";
import type { AgentColumn } from "@devdigest/shared";
import { notify } from "@/lib/toast";
import { failedErrors, statusChanges, statusSnapshot } from "./helpers";

/** Text for a polite live region: the agent and new status of every column that changed since the last poll. */
export function useStatusAnnouncement(
  columns: AgentColumn[] | undefined,
  describe: (column: AgentColumn) => string,
): string {
  const previous = React.useRef<ReturnType<typeof statusSnapshot> | null>(null);
  const describeRef = React.useRef(describe);
  describeRef.current = describe;
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    if (!columns) return;
    const changed = statusChanges(previous.current, columns);
    previous.current = statusSnapshot(columns);
    if (changed.length > 0) setText(changed.map((c) => describeRef.current(c)).join(". "));
  }, [columns]);
  return text;
}

/** Toast every distinct run error once per page view, however many columns share it. */
export function useErrorToasts(columns: AgentColumn[] | undefined): void {
  const seen = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (!columns) return;
    for (const text of failedErrors(columns)) {
      if (seen.current.has(text)) continue;
      seen.current.add(text);
      notify.error(text);
    }
  }, [columns]);
}
