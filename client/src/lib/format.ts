/* Shared number formatters for run cost / token displays (M1 Run Cost Badge). */

/** Placeholder for "no data": a run without a known cost is "—", never "$0.00". */
export const NO_VALUE = "—";

/**
 * Compact USD: ≥ $1 → 2 dp, ≥ $0.01 → 3 dp, below that 4 dp so cheap runs
 * (e.g. $0.0013) don't collapse to "$0.001" / "$0.00". null/undefined → "—".
 */
export function formatUsd(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return NO_VALUE;
  const abs = Math.abs(usd);
  const digits = abs >= 1 ? 2 : abs >= 0.01 || abs === 0 ? 3 : 4;
  return `$${usd.toFixed(digits)}`;
}

/** Token count: 950 → "950", 8_200 → "8.2K", 15_000 → "15K", 1_250_000 → "1.3M". */
export function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${trimZero((n / 1000).toFixed(1))}K`;
  return `${trimZero((n / 1_000_000).toFixed(1))}M`;
}

/** Input→output token pair, e.g. "8.2K→1.3K". */
export function formatTokenPair(tokensIn: number, tokensOut: number): string {
  return `${formatTokenCount(tokensIn)}→${formatTokenCount(tokensOut)}`;
}

function trimZero(s: string): string {
  return s.endsWith(".0") ? s.slice(0, s.length - 2) : s;
}

/**
 * Shorten `text` to at most `max` characters by replacing its middle with "…",
 * keeping both the start and the end (file names stay readable). Short text is returned as is.
 */
export function truncateMiddle(text: string, max: number): string {
  if (max < 2 || text.length <= max) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  const tail = keep - head;
  return `${text.slice(0, head)}…${tail > 0 ? text.slice(text.length - tail) : ""}`;
}

/** Run duration: under a minute "8.2s", longer "1m 05s"; null/undefined → "—", never "0s". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return NO_VALUE;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, "0")}s`;
}
