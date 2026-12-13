import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const SummarySchema = z.object({
  headline: z.string().min(1),
  risk: z.enum(['low', 'medium', 'high']),
});

export type Severity = 'info' | 'warning' | 'critical';

export interface FindingInput {
  file: string;
  line: number;
  severity: Severity;
  message: string;
}

export interface FindingsSummary {
  headline: string;
  risk: 'low' | 'medium' | 'high';
  costUsd: number;
}

export class SummaryError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'SummaryError';
  }
}

const ORDER: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
const MAX_FINDINGS = 20;

export function buildPrompt(findings: FindingInput[]): string {
  const lines = [...findings]
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line)
    .slice(0, MAX_FINDINGS)
    .map((f) => `- [${f.severity}] ${f.file}:${f.line} ${f.message}`);
  const omitted = findings.length - lines.length;
  if (omitted > 0) lines.push(`(${omitted} more omitted)`);
  return lines.join('\n');
}

export async function summarizeFindings(
  llm: LLMProvider,
  model: string,
  findings: FindingInput[],
): Promise<FindingsSummary> {
  if (findings.length === 0) {
    return { headline: 'No findings', risk: 'low', costUsd: 0 };
  }

  let result;
  try {
    result = await llm.completeStructured({
      model,
      schema: SummarySchema,
      schemaName: 'FindingsSummary',
      temperature: 0,
      messages: [
        { role: 'system', content: 'Summarize these code review findings in one headline and rate the risk.' },
        { role: 'user', content: buildPrompt(findings) },
      ],
    });
  } catch (err) {
    throw new SummaryError('Summary generation failed', err);
  }

  const hasCritical = findings.some((f) => f.severity === 'critical');
  return {
    headline: result.data.headline.trim(),
    risk: hasCritical ? 'high' : result.data.risk,
    costUsd: result.costUsd ?? 0,
  };
}
