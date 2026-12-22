import React from "react";
import { ELAPSED_TICK_MS } from "./constants";

/** Current time in ms, refreshed every second while `active`; frozen otherwise. */
export function useNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
