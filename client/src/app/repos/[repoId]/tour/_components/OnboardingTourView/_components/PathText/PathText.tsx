import { truncateMiddle } from "@/lib/format";
import { PATH_MAX_CHARS } from "../../constants";

/** A repo-relative file path in monospace, shortened in the middle; the full path is the tooltip and accessible name. */
export function PathText({ path, max = PATH_MAX_CHARS }: { path: string; max?: number }) {
  return (
    <code title={path} className="font-mono text-[13px] text-text-primary break-all">
      <span aria-hidden="true">{truncateMiddle(path, max)}</span>
      <span className="sr-only">{path}</span>
    </code>
  );
}
