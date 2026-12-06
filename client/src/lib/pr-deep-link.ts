/* pr-deep-link.ts — pure helpers for the PR page deep link into Files changed
   (`?tab=diff&file=<path>&line=<n>`). */

/** Build the PR page URL that opens Files changed at `file` (and `line`, when given). Other params are kept. */
export function buildDiffDeepLink(
  pathname: string,
  current: URLSearchParams,
  file: string,
  line?: number | null,
): string {
  const sp = new URLSearchParams(current.toString());
  sp.set("tab", "diff");
  sp.set("file", file);
  if (line != null) sp.set("line", String(line));
  else sp.delete("line");
  return `${pathname}?${sp.toString()}`;
}

/** Read the deep-link target from the URL. `line` is accepted only as a positive integer. */
export function parseDiffDeepLink(
  search: Pick<URLSearchParams, "get">,
): { file: string; line: number | null } | null {
  const file = search.get("file");
  if (!file) return null;
  const raw = search.get("line");
  const n = raw != null && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return { file, line: Number.isInteger(n) && n > 0 ? n : null };
}

/** Query string for switching to `tab`: drops the `file`/`line` deep-link target, keeps other params. */
export function tabSwitchSearch(current: URLSearchParams, tab: string): string {
  const sp = new URLSearchParams(current.toString());
  sp.set("tab", tab);
  sp.delete("file");
  sp.delete("line");
  return sp.toString();
}
