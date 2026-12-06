import type { ChatMessage, OnboardingCriticalPath, OnboardingReadingItem } from '@devdigest/shared';
import { INJECTION_GUARD, wrapUntrusted } from '@devdigest/reviewer-core';
import {
  FACTS_TOKEN_BUDGET,
  MAX_DIR_FACTS,
  MAX_ENDPOINT_FACTS,
  MAX_RANKED_FILES,
  MAX_SCRIPT_FACTS,
  README_BYTE_CAP,
  REPO_MAP_TOKEN_CAP,
} from '../constants.js';
import type { IndexSnapshotView } from '../types.js';
import { criticalReasonText, rankedDirs, readingReasonText } from './sections.js';

/** Prompt budget and message assembly. Pure: the token counter arrives as a parameter (OA-D1). */

export interface FactBlock {
  label: string;
  text: string;
}

export interface FittedFacts {
  blocks: FactBlock[];
  truncated: boolean;
  factsTokens: number;
}

export interface PromptTargets {
  critical: Pick<OnboardingCriticalPath, 'path' | 'kind' | 'reason'>[];
  reading: Pick<OnboardingReadingItem, 'path' | 'reason'>[];
}

interface Cuts {
  mapChars: number;
  endpoints: number;
  files: number;
  readmeChars: number;
}

/** Largest n in [0, max] with `fits(n)`, assuming `fits` is monotone (true up to a point). */
function largestFitting(max: number, fits: (n: number) => boolean): number {
  if (fits(max)) return max;
  let lo = 0;
  let hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Cut a UTF-8 string to at most `bytes` bytes without a broken character. */
function cutBytes(text: string, bytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= bytes) return text;
  return new TextDecoder('utf-8', { fatal: false }).decode(buf.subarray(0, bytes)).replace(/�+$/, '');
}

function cutMap(map: string, chars: number): string {
  if (chars >= map.length) return map;
  const head = map.slice(0, chars);
  const nl = head.lastIndexOf('\n');
  return nl > 0 ? head.slice(0, nl) : head;
}

/**
 * Facts sent to the model, limited to 6,000 tokens. Caps first, then cuts in the order
 * repo map, endpoints/crons, ranked files, README (lowest value first). The target
 * paths (critical + reading) are never cut (A-8).
 */
export function fitFactsToBudget(
  snapshot: IndexSnapshotView,
  targets: PromptTargets,
  count: (text: string) => number,
): FittedFacts {
  const facts = snapshot.repoFacts;
  const rankByPath = new Map(snapshot.files.map((f) => [f.path, f.rank]));
  const endpointRows = snapshot.fileFacts
    .filter((f) => f.endpoints.length > 0 || f.crons.length > 0)
    .sort((a, b) => (rankByPath.get(b.path) ?? 0) - (rankByPath.get(a.path) ?? 0) || (a.path < b.path ? -1 : 1))
    .slice(0, MAX_ENDPOINT_FACTS);
  const rankedFiles = snapshot.files.slice(0, MAX_RANKED_FILES);
  const map = snapshot.repoMap;
  const readme = facts?.readmeExcerpt ? cutBytes(facts.readmeExcerpt, README_BYTE_CAP) : '';

  const mapCapped = cutMapToTokens(map, count);

  const render = (c: Cuts): FactBlock[] => {
    const blocks: FactBlock[] = [];
    blocks.push({
      label: 'critical-path-targets',
      text: targets.critical.map((t) => `${t.path} — ${criticalReasonText(t.kind, t.reason)}`).join('\n'),
    });
    blocks.push({
      label: 'reading-path-targets',
      text: targets.reading.map((t) => `${t.path} — ${readingReasonText(t.reason)}`).join('\n'),
    });
    if (facts) {
      const meta = [
        `package manager: ${facts.packageManager}`,
        `languages: ${facts.languages.map((l) => `${l.language} (${l.files})`).join(', ') || 'none'}`,
        `compose services: ${facts.composeServices.join(', ') || 'none'}`,
        `env keys: ${facts.envKeys.join(', ') || 'none'}`,
        `make targets: ${facts.makeTargets.join(', ') || 'none'}`,
      ];
      blocks.push({ label: 'repo-facts', text: meta.join('\n') });
      const scripts = [...facts.scripts].sort((a, b) => (a.name < b.name ? -1 : 1)).slice(0, MAX_SCRIPT_FACTS);
      if (scripts.length > 0) {
        blocks.push({ label: 'root-scripts', text: scripts.map((s) => `${s.name}: ${s.command}`).join('\n') });
      }
    }
    const dirs = rankedDirs(snapshot.files).slice(0, MAX_DIR_FACTS);
    if (dirs.length > 0) blocks.push({ label: 'top-level-dirs', text: dirs.join('\n') });
    const files = rankedFiles.slice(0, c.files);
    if (files.length > 0) {
      blocks.push({
        label: 'ranked-files',
        text: files.map((f) => `${f.path} | rank ${f.rank.toFixed(4)} | imported by ${f.importedBy}`).join('\n'),
      });
    }
    const eps = endpointRows.slice(0, c.endpoints);
    if (eps.length > 0) {
      blocks.push({
        label: 'endpoints-and-crons',
        text: eps
          .map((e) => `${e.path}: ${[...e.endpoints, ...e.crons.map((x) => `cron ${x}`)].join('; ')}`)
          .join('\n'),
      });
    }
    const mapText = cutMap(mapCapped, c.mapChars);
    if (mapText) blocks.push({ label: 'repo-map', text: mapText });
    const readmeText = readme.slice(0, c.readmeChars);
    if (readmeText) blocks.push({ label: 'readme', text: cutBytes(readmeText, README_BYTE_CAP) });
    return blocks;
  };
  const tokens = (c: Cuts) => count(render(c).map((b) => b.text).join('\n'));

  const cuts: Cuts = {
    mapChars: mapCapped.length,
    endpoints: endpointRows.length,
    files: rankedFiles.length,
    readmeChars: readme.length,
  };
  let truncated = false;
  const stage = <K extends keyof Cuts>(key: K) => {
    if (tokens(cuts) <= FACTS_TOKEN_BUDGET) return;
    const max = cuts[key];
    cuts[key] = largestFitting(max, (n) => tokens({ ...cuts, [key]: n }) <= FACTS_TOKEN_BUDGET);
    if (cuts[key] < max) truncated = true;
  };
  stage('mapChars');
  stage('endpoints');
  stage('files');
  stage('readmeChars');

  const blocks = render(cuts);
  return { blocks, truncated, factsTokens: count(blocks.map((b) => b.text).join('\n')) };
}

/** Repo map cap of the budget table (1,500 tokens), shortened from the end. */
function cutMapToTokens(map: string, count: (text: string) => number): string {
  if (count(map) <= REPO_MAP_TOKEN_CAP) return map;
  const chars = largestFitting(map.length, (n) => count(cutMap(map, n)) <= REPO_MAP_TOKEN_CAP);
  return cutMap(map, chars);
}

/** System template + injection guard; every fact block is wrapped as untrusted data. */
export function buildTourMessages(systemTemplate: string, blocks: readonly FactBlock[]): ChatMessage[] {
  const user = blocks
    .map((b) => `## ${b.label}\n${wrapUntrusted(b.label, b.text)}`)
    .join('\n\n');
  return [
    { role: 'system', content: `${systemTemplate.trim()}\n\n${INJECTION_GUARD}` },
    { role: 'user', content: user },
  ];
}
