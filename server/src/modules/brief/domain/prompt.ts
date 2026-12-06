import type { BriefInputName, ChatMessage } from '@devdigest/shared';
import { INJECTION_GUARD, sanitizeUntrusted, wrapUntrusted } from '@devdigest/reviewer-core';
import {
  BLAST_CAP,
  FILES_CAP,
  FILE_CUT_RANK,
  FILE_CUT_RANK_REST,
  INPUT_TOKEN_BUDGET,
  INTENT_CAP,
  ISSUE_CAP,
  MAX_FILES,
  SPECS_CAP,
  TITLE_DESC_CAP,
} from '../constants.js';
import type { BlastFacts, BriefFacts, FileRow, IntentFacts, IssueFacts, SpecDoc } from '../types.js';
import { largestFitting } from '../../_shared/budget.js';
import { renderFileRow } from './files.js';

/** Prompt budget and message assembly. Pure: the token counter arrives as a parameter (OA-D1). */

export interface BriefBlock {
  label: string;
  text: string;
}

export interface FittedInput {
  messages: ChatMessage[];
  /** Server token count over the exact text of all messages. */
  inputTokens: number;
  truncated: boolean;
  truncatedInputs: Set<BriefInputName>;
}

/** Normalise untrusted text before it is counted: NFKC, invisible chars and HTML comments removed (AC-54). */
export const sanitizeText = (s: string): string => sanitizeUntrusted(s);

/** System template + injection guard; every input block is wrapped as untrusted data (AC-53). */
export function buildBriefMessages(systemTemplate: string, blocks: readonly BriefBlock[]): ChatMessage[] {
  const user = blocks.map((b) => `## ${b.label}\n${wrapUntrusted(b.label, b.text)}`).join('\n\n');
  return [
    { role: 'system', content: `${systemTemplate.trim()}\n\n${INJECTION_GUARD}` },
    { role: 'user', content: user },
  ];
}

/** First `chars` UTF-16 units of `text`, without a dangling high surrogate (a split pair makes the provider answer 400). */
export function cutChars(text: string, chars: number): string {
  if (chars >= text.length) return text;
  const head = text.slice(0, chars);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/** How much of each input is kept. Every field is a "keep" amount: smaller means a smaller text. */
interface Keep {
  descChars: number;
  issueChars: number;
  intentK: number;
  intentChars: number;
  blastFiles: number;
  blastLists: number;
  blastSymbols: number;
  fileKeep: number;
  specChars: number;
}

const maxIntentK = (i: IntentFacts) => Math.max(i.inScope.length, i.outOfScope.length, i.riskAreas.length);
const maxBlastList = (b: BlastFacts) => Math.max(b.endpoints.length, b.crons.length);

function renderIntent(i: IntentFacts, k: number, chars: number): string {
  const list = (label: string, items: string[]) =>
    `${label}:${items.slice(0, k).map((x) => `\n- ${x}`).join('') || ' none'}`;
  return [
    ...(i.stale ? ['(derived for an older commit)'] : []),
    `motivation: ${cutChars(i.intent, chars)}`,
    list('in scope', i.inScope),
    list('out of scope', i.outOfScope),
    list('risk areas', i.riskAreas),
    `confidence: ${i.confidence}`,
  ].join('\n');
}

function renderBlast(b: BlastFacts, files: number, lists: number, symbols: number): string {
  return [
    `summary: ${b.summary}`,
    `changed symbols: ${b.symbols.slice(0, symbols).map((s) => `${s.name} (${s.kind}) in ${s.file}`).join('; ') || 'none'}`,
    `caller files: ${b.callerFiles.slice(0, files).map((c) => `${c.file} (${c.callers} callers)`).join('; ') || 'none'}`,
    `endpoints affected: ${b.endpoints.slice(0, lists).join('; ') || 'none'}`,
    `crons affected: ${b.crons.slice(0, lists).join('; ') || 'none'}`,
  ].join('\n');
}

function renderIssue(i: IssueFacts, chars: number): string {
  return `#${i.number} ${i.title}\n\n${cutChars(i.body, chars)}`;
}

/** The first `chars` characters of all documents in path order: whole documents, then the last one shortened. */
function takeSpecs(docs: readonly SpecDoc[], chars: number): SpecDoc[] {
  const out: SpecDoc[] = [];
  let left = chars;
  for (const d of docs) {
    if (left <= 0) break;
    const text = cutChars(d.text, left);
    if (text.length > 0) out.push({ path: d.path, text });
    left -= d.text.length;
  }
  return out;
}

/** Row indexes ordered from the first to cut to the last: role rank, then the smallest change. */
function dropOrder(files: readonly FileRow[]): number[] {
  const rank = (f: FileRow) => FILE_CUT_RANK[f.role] ?? FILE_CUT_RANK_REST;
  return files
    .map((_, i) => i)
    .sort((a, b) => {
      const fa = files[a]!;
      const fb = files[b]!;
      return (
        rank(fa) - rank(fb) ||
        fa.additions + fa.deletions - (fb.additions + fb.deletions) ||
        a - b
      );
    });
}

function sanitizeFacts(f: BriefFacts): BriefFacts {
  return {
    ...f,
    title: sanitizeText(f.title),
    description: f.description === null ? null : sanitizeText(f.description),
    issue: f.issue && { ...f.issue, title: sanitizeText(f.issue.title), body: sanitizeText(f.issue.body) },
    intent: f.intent && {
      ...f.intent,
      intent: sanitizeText(f.intent.intent),
      inScope: f.intent.inScope.map(sanitizeText),
      outOfScope: f.intent.outOfScope.map(sanitizeText),
      riskAreas: f.intent.riskAreas.map(sanitizeText),
    },
    blast: f.blast && { ...f.blast, summary: sanitizeText(f.blast.summary) },
    specs: f.specs.map((d) => ({ path: d.path, text: sanitizeText(d.text) })),
  };
}

/**
 * Cut the inputs to the budget: per-input caps first, then (total over 8,000) in the order
 * specs → linked issue → description → blast → files (boilerplate, docs, tests, rest; smallest
 * change first). `intent` has a cap but no place in the cut order. Throws when nothing is left
 * to cut and the total is still over the budget (unreachable with a valid template, A-14).
 */
export function fitBriefInput(
  input: BriefFacts,
  systemTemplate: string,
  count: (text: string) => number,
): FittedInput {
  const f = sanitizeFacts(input);
  const truncatedInputs = new Set<BriefInputName>();
  const order = dropOrder(f.files);
  const specTotal = f.specs.reduce((n, d) => n + d.text.length, 0);

  const keep: Keep = {
    descChars: f.description?.length ?? 0,
    issueChars: f.issue?.body.length ?? 0,
    intentK: f.intent ? maxIntentK(f.intent) : 0,
    intentChars: f.intent?.intent.length ?? 0,
    blastFiles: f.blast?.callerFiles.length ?? 0,
    blastLists: f.blast ? maxBlastList(f.blast) : 0,
    blastSymbols: f.blast?.symbols.length ?? 0,
    fileKeep: Math.min(f.files.length, MAX_FILES),
    specChars: specTotal,
  };
  if (keep.fileKeep < f.files.length) truncatedInputs.add('files');

  const filesBlock = (k: Keep): BriefBlock | null => {
    const kept = new Set(order.slice(order.length - k.fileKeep));
    const rows = f.files.filter((_, i) => kept.has(i));
    return rows.length > 0 ? { label: 'files', text: rows.map(renderFileRow).join('\n') } : null;
  };
  const blocks = (k: Keep): BriefBlock[] => {
    const out: BriefBlock[] = [{ label: 'title', text: f.title }];
    if (f.description !== null && k.descChars > 0) {
      out.push({ label: 'description', text: cutChars(f.description, k.descChars) });
    }
    if (f.issue) out.push({ label: 'linked_issue', text: renderIssue(f.issue, k.issueChars) });
    if (f.intent) out.push({ label: 'intent', text: renderIntent(f.intent, k.intentK, k.intentChars) });
    if (f.blast) out.push({ label: 'blast', text: renderBlast(f.blast, k.blastFiles, k.blastLists, k.blastSymbols) });
    const files = filesBlock(k);
    if (files) out.push(files);
    const specs = takeSpecs(f.specs, k.specChars);
    if (specs.length > 0) {
      out.push({ label: 'specs', text: specs.map((d) => `### ${d.path}\n${d.text}`).join('\n\n') });
    }
    return out;
  };
  const messagesOf = (k: Keep) => buildBriefMessages(systemTemplate, blocks(k));
  const tokensOf = (k: Keep) => count(messagesOf(k).map((m) => m.content).join('\n'));
  const blockText = (k: Keep, label: string) => blocks(k).find((b) => b.label === label)?.text ?? '';

  const shrink = (key: keyof Keep, name: BriefInputName, fits: (k: Keep) => boolean) => {
    if (fits(keep)) return;
    const max = keep[key];
    keep[key] = largestFitting(max, (n) => fits({ ...keep, [key]: n }));
    if (keep[key] < max) truncatedInputs.add(name);
  };

  // Per-input caps.
  if (f.description !== null) {
    shrink('descChars', 'description', (k) => count(`${f.title}\n${cutChars(f.description!, k.descChars)}`) <= TITLE_DESC_CAP);
  }
  if (f.issue) shrink('issueChars', 'linked_issue', (k) => count(blockText(k, 'linked_issue')) <= ISSUE_CAP);
  if (f.intent) {
    shrink('intentK', 'intent', (k) => count(blockText(k, 'intent')) <= INTENT_CAP);
    shrink('intentChars', 'intent', (k) => count(blockText(k, 'intent')) <= INTENT_CAP);
  }
  if (f.blast) {
    shrink('blastFiles', 'blast', (k) => count(blockText(k, 'blast')) <= BLAST_CAP);
    shrink('blastLists', 'blast', (k) => count(blockText(k, 'blast')) <= BLAST_CAP);
    shrink('blastSymbols', 'blast', (k) => count(blockText(k, 'blast')) <= BLAST_CAP);
  }
  shrink('fileKeep', 'files', (k) => count(blockText(k, 'files')) <= FILES_CAP);
  if (f.specs.length > 0) shrink('specChars', 'specs', (k) => count(blockText(k, 'specs')) <= SPECS_CAP);

  // Total over the budget: cut in the fixed order.
  const fitsTotal = (k: Keep) => tokensOf(k) <= INPUT_TOKEN_BUDGET;
  if (f.specs.length > 0) shrink('specChars', 'specs', fitsTotal);
  if (f.issue) shrink('issueChars', 'linked_issue', fitsTotal);
  if (f.description !== null) shrink('descChars', 'description', fitsTotal);
  if (f.blast) {
    shrink('blastFiles', 'blast', fitsTotal);
    shrink('blastLists', 'blast', fitsTotal);
    shrink('blastSymbols', 'blast', fitsTotal);
  }
  shrink('fileKeep', 'files', fitsTotal);

  const messages = messagesOf(keep);
  const inputTokens = tokensOf(keep);
  if (inputTokens > INPUT_TOKEN_BUDGET) throw new Error('brief input over budget');
  return { messages, inputTokens, truncated: truncatedInputs.size > 0, truncatedInputs };
}
