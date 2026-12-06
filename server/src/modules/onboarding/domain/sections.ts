import type {
  OnboardingCriticalPath,
  OnboardingCriticalReason,
  OnboardingReadingItem,
  OnboardingReadingReason,
  OnboardingRunStep,
  OnboardingArchitecture,
  OnboardingRankSignal,
} from '@devdigest/shared';
import {
  CRITICAL_PATHS_MAX,
  DIAGRAM_NODES_MAX,
  ENTRY_POINTS_MAX,
  EXCLUDED_DIR_NAMES,
  EXCLUDED_FILE_PATTERNS,
  READING_PATH_SIZE,
} from '../constants.js';
import type { IndexSnapshotView, RankedFileView, RepoFactsView } from '../types.js';

/** Pure, deterministic section builders: same snapshot, same output (OA-D1). */

const byRankThenPath = (a: RankedFileView, b: RankedFileView): number =>
  b.rank - a.rank || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Reference table "Excluded from the reading path". */
export function isExcludedFromReadingPath(path: string): boolean {
  const segments = path.split('/');
  if (segments.slice(0, -1).some((s) => EXCLUDED_DIR_NAMES.includes(s))) return true;
  return EXCLUDED_FILE_PATTERNS.some((re) => re.test(path));
}

/** Top files by rank that are not excluded; reason carries the facts as numbers. */
export function selectReadingPath(
  files: readonly RankedFileView[],
): Omit<OnboardingReadingItem, 'why'>[] {
  return files
    .filter((f) => !isExcludedFromReadingPath(f.path))
    .sort(byRankThenPath)
    .slice(0, READING_PATH_SIZE)
    .map((f, i) => ({
      position: i + 1,
      path: f.path,
      reason: { rank_position: i + 1, imported_by: f.importedBy },
    }));
}

/** Entry point (A-4): not excluded, imported by no indexed file, imports at least one. */
export function isEntryPoint(file: RankedFileView): boolean {
  return !isExcludedFromReadingPath(file.path) && file.importedBy === 0 && file.imports >= 1;
}

interface CriticalCandidate {
  file: RankedFileView;
  kind: OnboardingCriticalPath['kind'];
  endpoints: number;
  crons: number;
}

function criticalCandidates(snapshot: IndexSnapshotView): CriticalCandidate[] {
  const facts = new Map(snapshot.fileFacts.map((f) => [f.path, f]));
  const out: CriticalCandidate[] = [];
  for (const file of snapshot.files) {
    const ff = facts.get(file.path);
    const endpoints = ff?.endpoints.length ?? 0;
    const crons = ff?.crons.length ?? 0;
    const entry = isEntryPoint(file);
    if (endpoints === 0 && crons === 0 && !entry) continue;
    const kind = endpoints > 0 ? 'endpoint' : crons > 0 ? 'cron' : 'entry_point';
    out.push({ file, kind, endpoints, crons });
  }
  return out.sort((a, b) => byRankThenPath(a.file, b.file));
}

/** At most 6 files that declare endpoints or crons, or are entry points. */
export function selectCriticalPaths(
  snapshot: IndexSnapshotView,
): Omit<OnboardingCriticalPath, 'note'>[] {
  return criticalCandidates(snapshot)
    .slice(0, CRITICAL_PATHS_MAX)
    .map((c) => ({
      path: c.file.path,
      kind: c.kind,
      reason: {
        endpoints: c.endpoints,
        crons: c.crons,
        imports: c.file.imports,
        imported_by: c.file.importedBy,
      },
    }));
}

/** Entry points of the repo, rank order (architecture facts). */
export function selectEntryPoints(files: readonly RankedFileView[]): string[] {
  return files
    .filter(isEntryPoint)
    .sort(byRankThenPath)
    .slice(0, ENTRY_POINTS_MAX)
    .map((f) => f.path);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** English text of a critical path reason. Used for the prompt only, never returned in the tour. */
export function criticalReasonText(kind: OnboardingCriticalPath['kind'], r: OnboardingCriticalReason): string {
  const head =
    kind === 'endpoint'
      ? `declares ${plural(r.endpoints, 'endpoint', 'endpoints')}`
      : kind === 'cron'
        ? `declares ${plural(r.crons, 'cron', 'crons')}`
        : `entry point, imports ${plural(r.imports, 'file', 'files')}`;
  return `${head} · imported by ${plural(r.imported_by, 'file', 'files')}`;
}

/** English text of a reading path reason (prompt only). */
export function readingReasonText(r: OnboardingReadingReason): string {
  return `#${r.rank_position} by import rank · imported by ${plural(r.imported_by, 'file', 'files')}`;
}

/** Top-level directory of a path, or null for a file in the repo root. */
export function topLevelDir(path: string): string | null {
  const i = path.indexOf('/');
  return i > 0 ? path.slice(0, i) : null;
}

/** Top-level directories by summed rank (at most 20), rank DESC then name ASC. */
export function rankedDirs(files: readonly RankedFileView[]): string[] {
  const sums = new Map<string, number>();
  for (const f of files) {
    const dir = topLevelDir(f.path);
    if (dir) sums.set(dir, (sums.get(dir) ?? 0) + f.rank);
  }
  return [...sums.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, DIAGRAM_NODES_MAX)
    .map(([dir]) => dir);
}

export interface Diagram {
  mermaid: string;
  components: OnboardingArchitecture['components'];
  connections: OnboardingArchitecture['connections'];
}

const label = (s: string) => s.replace(/["\\\n\r]/g, "'");

/** Directories as nodes, one edge per directed directory pair with an import, Compose services as stores. */
export function buildDiagram(snapshot: IndexSnapshotView): Diagram {
  const dirs = rankedDirs(snapshot.files);
  const services = snapshot.repoFacts?.composeServices ?? [];
  const index = new Map(dirs.map((d, i) => [d, i]));
  const pairs = new Set<string>();
  for (const e of snapshot.edges) {
    const from = topLevelDir(e.from);
    const to = topLevelDir(e.to);
    if (from && to && from !== to && index.has(from) && index.has(to)) pairs.add(`${from}\u0000${to}`);
  }
  const connections = [...pairs]
    .map((p) => p.split('\u0000') as [string, string])
    .sort((a, b) => (index.get(a[0])! - index.get(b[0])!) || (index.get(a[1])! - index.get(b[1])!))
    .map(([from, to]) => ({ from, to }));
  const components: OnboardingArchitecture['components'] = [
    ...dirs.map((name) => ({ name, kind: 'directory' as const })),
    ...services.map((name) => ({ name, kind: 'service' as const })),
  ];
  if (components.length === 0) return { mermaid: '', components, connections };
  const lines = ['flowchart LR'];
  dirs.forEach((d, i) => lines.push(`  d${i}["${label(d)}"]`));
  services.forEach((s, i) => lines.push(`  s${i}[("${label(s)}")]`));
  for (const c of connections) lines.push(`  d${index.get(c.from)} --> d${index.get(c.to)}`);
  return { mermaid: lines.join('\n'), components, connections };
}

/** Reference table "Run steps". A step appears only when its fact exists (A-6). */
export function buildRunSteps(facts: RepoFactsView | null): OnboardingRunStep[] {
  if (!facts) return [];
  const steps: OnboardingRunStep[] = [];
  const pm = facts.packageManager;
  if (pm !== 'none') {
    steps.push({ step: 'install', command: `${pm} install`, source: facts.lockfile ?? 'package.json' });
  }
  if (facts.envKeys.length > 0) {
    const envFile = facts.envFile ?? '.env.example';
    steps.push({
      step: 'environment',
      command: `cp ${envFile} .env  # ${facts.envKeys.join(' ')}`,
      source: envFile,
    });
  }
  if (facts.composeServices.length > 0) {
    steps.push({
      step: 'services',
      command: `docker compose up -d ${facts.composeServices.join(' ')}`,
      source: facts.composeFile ?? 'docker-compose.yml',
    });
  }
  if (pm !== 'none') {
    const script = ['dev', 'start'].find((n) => facts.scripts.some((s) => s.name === n));
    if (script) steps.push({ step: 'run', command: `${pm} run ${script}`, source: 'package.json' });
  } else {
    const target = ['dev', 'run', 'start'].find((n) => facts.makeTargets.includes(n));
    if (target) steps.push({ step: 'run', command: `make ${target}`, source: 'Makefile' });
  }
  return steps;
}

/** Fact list + diagram of the architecture section (no narrative). */
export function buildArchitecture(snapshot: IndexSnapshotView): OnboardingArchitecture {
  const diagram = buildDiagram(snapshot);
  return {
    narrative: null,
    facts: {
      languages: snapshot.repoFacts?.languages ?? [],
      package_manager: snapshot.repoFacts?.packageManager ?? null,
      top_level_dirs: rankedDirs(snapshot.files),
      entry_points: selectEntryPoints(snapshot.files),
    },
    diagram: diagram.mermaid,
    components: diagram.components,
    connections: diagram.connections,
  };
}

/** `import_graph` while hotness is 0 everywhere (always in M5). */
export function rankSignal(files: readonly RankedFileView[]): OnboardingRankSignal {
  return files.some((f) => f.hotness > 0) ? 'import_graph_and_hotness' : 'import_graph';
}

export interface DeterministicSections {
  architecture_overview: OnboardingArchitecture;
  critical_paths: OnboardingCriticalPath[];
  how_to_run: OnboardingRunStep[];
  guided_reading: OnboardingReadingItem[];
  first_tasks: never[];
}

/** The skeleton content: every list and the diagram, no model text, no tasks. */
export function buildDeterministicSections(snapshot: IndexSnapshotView): DeterministicSections {
  return {
    architecture_overview: buildArchitecture(snapshot),
    critical_paths: selectCriticalPaths(snapshot).map((c) => ({ ...c, note: null })),
    how_to_run: buildRunSteps(snapshot.repoFacts),
    guided_reading: selectReadingPath(snapshot.files).map((r) => ({ ...r, why: null })),
    first_tasks: [],
  };
}
