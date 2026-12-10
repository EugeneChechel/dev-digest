import type { ChatMessage } from '@devdigest/shared';
import { INJECTION_GUARD, wrapUntrusted } from '@devdigest/reviewer-core';
import type { ScanFile } from './scan-input.js';

/** A path goes into a delimiter attribute: keep it on one line and free of quote/angle characters. */
function label(path: string): string {
  return `file:${path.replace(/[\r\n"<>]/g, '_')}`;
}

/**
 * System template + injection guard; every file and the known-rules block is
 * wrapped as untrusted data. Text is NOT sanitised (NFKC, comment stripping):
 * that would shift lines and break snippet grounding.
 */
export function buildConventionMessages(
  systemTemplate: string,
  files: readonly ScanFile[],
  knownRules: readonly string[],
): ChatMessage[] {
  const blocks = files.map((f) => `## ${label(f.path)}\n${wrapUntrusted(label(f.path), f.text)}`);
  const known = knownRules.length
    ? knownRules.map((r) => `- ${r.replace(/\s+/g, ' ')}`).join('\n')
    : 'none';
  blocks.push(`## known rules (do not propose these again)\n${wrapUntrusted('known_rules', known)}`);
  return [
    { role: 'system', content: `${systemTemplate.trim()}\n\n${INJECTION_GUARD}` },
    { role: 'user', content: blocks.join('\n\n') },
  ];
}
