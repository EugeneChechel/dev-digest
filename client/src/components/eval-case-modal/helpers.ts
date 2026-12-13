/* Pure rules of the eval case modal: what is saveable, how edits survive a reload, which field
   a server error points at. No React, no I/O (FUA-C2). */
import type { EvalExpectation } from "@devdigest/shared";
import { EVAL_MAX_EXPECTATIONS } from "@/lib/eval";
import { NEW_EXPECTATION } from "./constants";

/** What the user changed in draft mode. A missing key follows the loaded draft. */
export interface DraftEdits {
  name?: string;
  notes?: string;
  agentId?: string;
  expectations?: EvalExpectation[];
}

export type ErrorGroup = "name" | "notes" | "expectations";

export function needsConfirm(expectations: EvalExpectation[]): boolean {
  return expectations.some((e) => e.kind === "must_not_flag");
}

export function expectationValid(e: EvalExpectation): boolean {
  return (
    e.file.trim().length > 0 &&
    Number.isInteger(e.start_line) &&
    Number.isInteger(e.end_line) &&
    e.start_line >= 1 &&
    e.end_line >= e.start_line
  );
}

export function expectationsValid(list: EvalExpectation[]): boolean {
  return list.length >= 1 && list.length <= EVAL_MAX_EXPECTATIONS && list.every(expectationValid);
}

interface SaveState {
  name: string;
  expectations: EvalExpectation[];
  confirmed: boolean;
  pending: boolean;
}

function commonSaveable(s: SaveState): boolean {
  if (s.pending || s.name.trim().length === 0) return false;
  if (!expectationsValid(s.expectations)) return false;
  return !needsConfirm(s.expectations) || s.confirmed;
}

/** Save in draft mode (AC-7, AC-10, AC-15): needs an agent, a settled draft and no size problem. */
export function canSaveDraft(s: SaveState & { agentId: string; tooLarge: boolean; settled: boolean }): boolean {
  return commonSaveable(s) && s.agentId.length > 0 && !s.tooLarge && s.settled;
}

export function canSaveEdit(s: SaveState): boolean {
  return commonSaveable(s);
}

/** "Reload draft" keeps name, notes and agent but takes the expectation from the new draft (AC-13). */
export function keepIdentityOnReload(current: { name: string; notes: string; agentId: string }): DraftEdits {
  return { name: current.name, notes: current.notes, ...(current.agentId ? { agentId: current.agentId } : {}) };
}

/** Which part of the form a server error `details.field` belongs to; `null` = show at the top. */
export function errorGroup(field: unknown): ErrorGroup | null {
  if (typeof field !== "string") return null;
  if (field === "name") return "name";
  if (field === "notes") return "notes";
  if (field.startsWith("expectations")) return "expectations";
  return null;
}

export function replaceAt<T>(list: T[], index: number, patch: Partial<T>): T[] {
  return list.map((item, i) => (i === index ? { ...item, ...patch } : item));
}

export function removeAt<T>(list: T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

/** A new expectation on the file of the last one. */
export function appendExpectation(list: EvalExpectation[]): EvalExpectation[] {
  if (list.length >= EVAL_MAX_EXPECTATIONS) return list;
  const last = list[list.length - 1];
  return [...list, { ...NEW_EXPECTATION, file: last?.file ?? "" }];
}

export function bytesToKb(bytes: number): number {
  return bytes / 1024;
}

/** Integer from an input value; empty or invalid text becomes 0 (which the form marks invalid). */
export function toInt(value: string): number {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
}

/** Case Editor: a name, a PR title and a pasted diff on top of the shared save rules. */
export function canSaveManual(s: SaveState & { prTitle: string; diff: string; tooLarge: boolean }): boolean {
  return commonSaveable(s) && s.prTitle.trim().length > 0 && s.diff.trim().length > 0 && !s.tooLarge;
}

/** Files of a pasted unified diff, from its `+++ b/…` headers (deleted files are skipped). */
export function diffFiles(diff: string): string[] {
  const out: string[] = [];
  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith("+++ ")) continue;
    const path = line.slice(4).trim().replace(/^b\//, "");
    if (path && path !== "/dev/null" && !out.includes(path)) out.push(path);
  }
  return out;
}
