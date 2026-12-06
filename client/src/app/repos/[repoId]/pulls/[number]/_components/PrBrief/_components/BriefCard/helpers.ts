/** Pure helpers of the PR Brief block (M5): no React, no hooks. */
import type { BriefInput, BriefMetadata, BriefStaleReason } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { KNOWN_ERROR_CODES, MISSING_HINT, type MissingHint } from "./constants";

export interface MissingInputRow {
  name: BriefInput["name"];
  reason: NonNullable<BriefInput["reason"]>;
  hint: MissingHint | null;
}

/** Inputs the brief was generated without, with the hint to fix each one. */
export function missingInputRows(inputs: BriefInput[]): MissingInputRow[] {
  const rows: MissingInputRow[] = [];
  for (const i of inputs) {
    if (i.status !== "missing" || !i.reason) continue;
    rows.push({ name: i.name, reason: i.reason, hint: MISSING_HINT[`${i.name}:${i.reason}`] ?? null });
  }
  return rows;
}

export interface GenerationError {
  /** Key under `brief.card.errors`. */
  key: string;
  values: Record<string, string>;
  /** True when the message should link to Settings. */
  settingsLink: boolean;
}

/** Message key and values for a failed generation request. */
export function generationErrorKey(err: unknown): GenerationError {
  if (err instanceof ApiError) {
    if (err.status === 429) return { key: "rateLimited", values: {}, settingsLink: false };
    const code = (KNOWN_ERROR_CODES as readonly string[]).includes(err.code ?? "") ? err.code : null;
    if (code === "no_api_key") {
      const d = err.details as { provider?: unknown } | null | undefined;
      const provider = typeof d?.provider === "string" ? d.provider : "LLM";
      return { key: code, values: { provider }, settingsLink: true };
    }
    if (code) return { key: code, values: {}, settingsLink: false };
    return { key: "other", values: { message: err.message }, settingsLink: false };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { key: "other", values: { message }, settingsLink: false };
}

/** Number of risks and review focus items the server removed as not grounded. */
export function droppedTotal(meta: Pick<BriefMetadata, "dropped">): number {
  return meta.dropped.risks + meta.dropped.review_focus;
}

/** Message keys (under `brief.card`) of the stale badges. */
export function staleKeys(reasons: BriefStaleReason[]): string[] {
  return reasons.map((r) => `stale.${r}`);
}

/** True when `path` is one of the PR's changed files (exact, case-sensitive). */
export function isPrFile(files: ReadonlyArray<{ path: string }>, path: string): boolean {
  return files.some((f) => f.path === path);
}
