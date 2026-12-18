/**
 * ci — domain types. The repository maps DB rows into these so no Drizzle
 * type leaves infrastructure (OA-D2). API shapes come from @devdigest/shared.
 */
import type { CiFailOn, CiRunStatus, Provider, Verdict } from '@devdigest/shared';

/** What the export needs from an agent. */
export interface CiAgent {
  id: string;
  name: string;
  provider: Provider;
  model: string;
  systemPrompt: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  ciFailOn: CiFailOn;
}

/** A linked skill; same fields the review prompt uses. */
export interface CiSkill {
  id: string;
  name: string;
  description: string;
  body: string;
  enabled: boolean;
}

/** An agent with its linked skills in link order. */
export interface CiAgentBundle {
  agent: CiAgent;
  skills: CiSkill[];
}

/** A connected repo. */
export interface CiRepo {
  id: string;
  owner: string;
  name: string;
  fullName: string;
}

/** One file of the export; `contents` is text, the runner bundle included. */
export interface ExportFile {
  path: string;
  contents: string;
  editable: boolean;
}

/** A stored installation with the status of its latest imported run. */
export interface CiInstallationRecord {
  id: string;
  agentId: string;
  repo: string;
  targetType: 'gha' | 'circle' | 'jenkins' | 'cli';
  slug: string;
  workflowVersion: number;
  installedAt: Date;
  lastRunStatus: CiRunStatus | null;
  lastRunAt: Date | null;
}

/** One CI run to store: a finished `agent_runs` row plus its `ci_runs` companion. */
export interface CiRunInsert {
  agentId: string | null;
  installationId: string | null;
  repo: string;
  prNumber: number | null;
  githubRunId: number;
  runAttempt: number;
  agentSlug: string;
  verdict: Verdict | null;
  githubUrl: string;
  /** PR head commit of the workflow run (from GitHub, not from the artifact). */
  headSha: string;
  ranAt: Date;
  failed: boolean;
  error: string | null;
  findingsCount: number | null;
  costUsd: number | null;
  durationMs: number | null;
}

/** Logging port (Fastify's pino satisfies it). */
export interface CiLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}
