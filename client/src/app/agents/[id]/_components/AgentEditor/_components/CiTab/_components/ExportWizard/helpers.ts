import type { CiTrigger } from "@devdigest/shared";
import { CI_TRIGGERS } from "@/lib/ci";

/** Toggles a trigger, keeping the canonical order. The last remaining trigger cannot be removed. */
export function toggleTrigger(current: readonly CiTrigger[], trigger: CiTrigger): CiTrigger[] {
  const on = current.includes(trigger);
  if (on && current.length === 1) return [...current];
  return CI_TRIGGERS.filter((t) => (t === trigger ? !on : current.includes(t)));
}
