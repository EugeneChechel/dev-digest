/**
 * brief — domain types. Structural views of other modules' facades: this module
 * never imports their files (OA-B1), the container wires them.
 */
import type { BriefInput, BriefInputName, PrFileStatus, SmartDiffRole } from '@devdigest/shared';

/** Outcome of one generation, for the log. */
export type GenerationOutcome = 'stored' | 'failed' | 'discarded';

/** Smart diff role of a file (classifier injected by the container). */
export type FileRole = SmartDiffRole;

/** Change status sent for a file. `unknown` = no stored status and no patch. */
export type FileChangeStatus = PrFileStatus | 'unknown';

/** New-side line range of a diff hunk (inclusive). */
export interface LineRange {
  start: number;
  end: number;
}

/** One file row of the `files` input. */
export interface FileRow {
  path: string;
  role: FileRole;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  /** `null` = no patch → `no line data`. */
  ranges: LineRange[] | null;
}

/** The result of assembling one input. `facts` is null for a missing input. */
export interface InputResult<T> {
  input: BriefInput;
  facts: T | null;
}

export interface IntentFacts {
  intent: string;
  inScope: string[];
  outOfScope: string[];
  riskAreas: string[];
  confidence: string;
  stale: boolean;
}

export interface BlastFacts {
  summary: string;
  symbols: { name: string; file: string; kind: string }[];
  /** Sorted by caller count (desc), then path. */
  callerFiles: { file: string; callers: number }[];
  endpoints: string[];
  crons: string[];
}

export interface IssueFacts {
  number: number;
  title: string;
  body: string;
}

export interface SpecDoc {
  path: string;
  text: string;
}

/** Everything the prompt budget works on. Texts are raw; `prompt.ts` sanitizes. */
export interface BriefFacts {
  title: string;
  description: string | null;
  issue: IssueFacts | null;
  intent: IntentFacts | null;
  blast: BlastFacts | null;
  files: FileRow[];
  specs: SpecDoc[];
}

/** Names of inputs whose text was cut. */
export type TruncatedInputs = Set<BriefInputName>;

/** Logging port (Fastify's pino satisfies it). */
export interface BriefLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}
