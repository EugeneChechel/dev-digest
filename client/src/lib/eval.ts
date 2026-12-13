/* eval.ts — client-side constants and pure formatters for the Eval Pipeline (SPEC-22).
   Runtime constants mirror the server (`server/src/modules/evals/constants.ts`) because
   `client/` imports only types from `@devdigest/shared` (FUA-C5, client INSIGHTS). */

/** Largest frozen input a case may keep (bytes); mirrors the server limit (200 KB). */
export const EVAL_INPUT_MAX_BYTES = 200 * 1024;

/** Most expectations one case may hold; mirrors the server limit. */
export const EVAL_MAX_EXPECTATIONS = 20;

/** Poll interval of a queued or running eval run (SPEC-22 AC-25). */
export const EVAL_POLL_MS = 2000;

/** Run statuses that mean "not finished yet". */
export const ACTIVE_RUN_STATUSES = ["queued", "running"] as const;

export function isActiveRunStatus(status: string | null | undefined): boolean {
  return (ACTIVE_RUN_STATUSES as readonly string[]).includes(status ?? "");
}

/** Link to the Evals tab of an agent. */
export function evalsTabHref(agentId: string): string {
  return `/agents/${agentId}?tab=evals`;
}

/** Percent of a 0..1 rate; `null` has no value and shows `naLabel` (SPEC-22 AC-46). */
export function formatRate(value: number | null | undefined, naLabel: string, locale = "en"): string {
  if (value == null || !Number.isFinite(value)) return naLabel;
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(value);
}

export type DeltaKind = "rate" | "count" | "usd";
export type DeltaDirection = "up" | "down" | "flat";

/** Arrow shown next to a delta; `flat` has none (the sign carries the meaning, AC-47). */
export const DELTA_ARROW: Record<DeltaDirection, string> = { up: "▲", down: "▼", flat: "" };

export function deltaDirection(delta: number | null | undefined): DeltaDirection | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "flat";
}

/** Delta with an explicit sign (`+5%`, `-2`, `+$0.012`); `null` when there is nothing to compare. */
export function signedDelta(delta: number | null | undefined, kind: DeltaKind, locale = "en"): string | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  const sign = { signDisplay: "exceptZero" } as const;
  if (kind === "rate") {
    return new Intl.NumberFormat(locale, { ...sign, style: "percent", maximumFractionDigits: 0 }).format(delta);
  }
  if (kind === "count") {
    return new Intl.NumberFormat(locale, { ...sign, maximumFractionDigits: 0 }).format(delta);
  }
  const digits = Math.abs(delta) >= 1 ? 2 : Math.abs(delta) >= 0.01 || delta === 0 ? 3 : 4;
  const body = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(delta));
  if (delta === 0) return body;
  return `${delta > 0 ? "+" : "-"}${body}`;
}
