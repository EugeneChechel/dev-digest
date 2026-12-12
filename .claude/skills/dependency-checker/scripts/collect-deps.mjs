#!/usr/bin/env node
/**
 * collect-deps.mjs: gather dependency facts for every package in the repo, as JSON.
 *
 * Read-only and offline: reads package.json, lockfile names, tsconfig paths, node_modules
 * and source files. It never installs, never calls the registry, never writes a file
 * (unless --out is given).
 *
 * Usage (from the repo root):
 *   node .claude/skills/dependency-checker/scripts/collect-deps.mjs [options]
 *
 * Options:
 *   --packages server,client   only these top-level package dirs (default: all with a package.json)
 *   --top <n>                  external deps per package in the Mermaid chart (default 6)
 *   --out <file>               also write the JSON to this file
 *   --mermaid                  print only the Mermaid chart (for a quick look)
 *
 * Output: { generatedAt, root, packages[], internalEdges[], drift[], findings[], mermaid }
 * Sizes are on-disk KB of the installed package folder itself (not its transitive deps).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const ROOT = findRepoRoot(process.cwd());
const ONLY = opt('--packages', '')?.split(',').filter(Boolean) ?? [];
const TOP = Number(opt('--top', '6'));
const OUT = opt('--out', '');
const MERMAID_ONLY = args.includes('--mermaid');

// ---------- constants ----------
/** Folders never scanned for packages or sources. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'clones', 'results', '.turbo', 'out']);
const SRC_EXT = /\.(m|c)?(t|j)sx?$/;
const TEST_FILE = /(\.test\.|\.spec\.|\.it\.test\.|\/test\/|\/tests\/|\/__tests__\/|\/e2e\/|\.eval\.|\.cases\.)/;
const CONFIG_FILE = /(^|\/)[^/]*\.config\.(m|c)?(t|j)s$|(^|\/)(drizzle|vitest|playwright|next|tsup|postcss|tailwind|eslint)[^/]*\.(m|c)?(t|j)s$/;
const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
/** Runtime deps imported by at least this many production files count as "core". */
const CORE_FILE_THRESHOLD = 10;
/** Bins of common tools, used when node_modules is missing (can't read their package.json). */
const KNOWN_BINS = {
  typescript: ['tsc', 'tsserver'],
  'dependency-cruiser': ['depcruise', 'depcruise-baseline'],
  'drizzle-kit': ['drizzle-kit'],
  vitest: ['vitest'],
  tsx: ['tsx'],
  tsup: ['tsup'],
  next: ['next'],
  '@playwright/test': ['playwright'],
  eslint: ['eslint'],
  prettier: ['prettier'],
};
/** Repo-level files that may run a package's bins from outside it. */
const REPO_SCRIPT_GLOBS = [['scripts', /\.(sh|mjs|js|ts)$/], ['.github/workflows', /\.ya?ml$/]];
/** A runtime dep at or above this installed size (KB) is "heavy". */
const HEAVY_KB = 10_000;

// ---------- helpers ----------
function findRepoRoot(start) {
  let d = resolve(start);
  while (d !== dirname(d)) {
    if (existsSync(join(d, '.git'))) return d;
    d = dirname(d);
  }
  return resolve(start);
}
/** JSON first; JSONC (tsconfig: comments, trailing commas) as a string-aware fallback. */
function stripJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
      if (i === 0) break;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
const readJson = (p) => {
  let text;
  try {
    text = readFileSync(p, 'utf8');
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(stripJsonc(text));
    } catch {
      return undefined;
    }
  }
};
const existsAsModule = (p) =>
  ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.js'].some((x) => existsSync(p + x) || existsSync(p.replace(/\.js$/, '') + x));
/** Can `dep` be resolved from `dir` (own node_modules or a hoisted parent)? */
function resolvable(dep, dir) {
  for (let d = dir; d.startsWith(ROOT); d = dirname(d)) {
    if (existsSync(join(d, 'node_modules', dep))) return true;
    if (d === ROOT) break;
  }
  return false;
}
const rel = (p) => relative(ROOT, p).split(sep).join('/');

function duKb(path) {
  try {
    const out = execFileSync('du', ['-sk', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return Number(out.split(/\s+/)[0]);
  } catch {
    return null;
  }
}

function walk(dir, files = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.storybook') continue;
    if (SKIP_DIRS.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, files);
    else if (SRC_EXT.test(e.name) && !e.name.endsWith('.d.ts')) files.push(p);
  }
  return files;
}

/** 'react-dom/client' → 'react-dom', '@a/b/c' → '@a/b' */
const pkgOf = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|vi\.mock\(\s*['"]([^'"]+)['"]/g;

/** [{ spec, dynamic }]: dynamic = import('x'), i.e. already lazy-loaded. */
function importsOf(file) {
  const src = readFileSync(file, 'utf8');
  const out = [];
  for (const m of src.matchAll(IMPORT_RE)) out.push({ spec: m[1] ?? m[2] ?? m[3] ?? m[4], dynamic: Boolean(m[2]) });
  return out;
}

const repoScriptText = REPO_SCRIPT_GLOBS.flatMap(([d, re]) => {
  const dir = join(ROOT, d);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => re.test(f)).map((f) => readFileSync(join(dir, f), 'utf8'));
}).join('\n');

function packageManager(dir) {
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(dir, 'package-lock.json'))) return 'npm';
  if (existsSync(join(dir, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(dir, 'bun.lockb')) || existsSync(join(dir, 'bun.lock'))) return 'bun';
  return 'none';
}

/** tsconfig "paths" → [{ alias, targetDir }] (self-aliases like "@/*" are dropped later). */
function tsAliases(dir) {
  const ts = readJson(join(dir, 'tsconfig.json'));
  const paths = ts?.compilerOptions?.paths ?? {};
  const base = resolve(dir, ts?.compilerOptions?.baseUrl ?? '.');
  return Object.entries(paths)
    .map(([alias, targets]) => ({
      alias: alias.replace(/\/\*$/, ''),
      target: resolve(base, String(targets[0]).replace(/\/\*$/, '').replace(/\/index\.(t|j)sx?$/, '').replace(/\/index\.d\.c?ts$/, '')),
    }))
    // "zod": ["./node_modules/zod"] pins an npm package, it is not an internal alias
    .filter((a) => !a.target.split(sep).includes('node_modules'));
}

// ---------- discover packages ----------
const pkgDirs = readdirSync(ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.'))
  .map((e) => join(ROOT, e.name))
  .filter((d) => existsSync(join(d, 'package.json')))
  .filter((d) => !ONLY.length || ONLY.includes(rel(d)));
if (existsSync(join(ROOT, 'package.json')) && (!ONLY.length || ONLY.includes('.'))) pkgDirs.unshift(ROOT);

const packages = [];
const internalEdges = [];
const findings = [];
const finding = (f) => findings.push(f);

for (const dir of pkgDirs) {
  const name = rel(dir) || '.';
  const pj = readJson(join(dir, 'package.json')) ?? {};
  const pm = packageManager(dir);
  const nm = join(dir, 'node_modules');
  const installed = existsSync(nm);
  const aliases = tsAliases(dir);
  const workspaceFile = existsSync(join(dir, 'pnpm-workspace.yaml'));

  // declared deps
  const declared = new Map();
  for (const [field, kind] of [
    ['dependencies', 'prod'],
    ['devDependencies', 'dev'],
    ['peerDependencies', 'peer'],
    ['optionalDependencies', 'optional'],
  ]) {
    for (const [dep, range] of Object.entries(pj[field] ?? {})) {
      if (!declared.has(dep)) declared.set(dep, { name: dep, kind, range });
    }
  }

  // sources and imports
  const files = walk(dir).filter((f) => !f.startsWith(nm));
  const usage = new Map(); // dep → { prodFiles:Set, testFiles:Set, configFiles:Set }
  const undeclared = new Map();
  for (const f of files) {
    const r = rel(f);
    const role = TEST_FILE.test('/' + r) ? 'test' : CONFIG_FILE.test(r) ? 'config' : 'prod';
    for (const { spec, dynamic } of importsOf(f)) {
      if (!spec || BUILTINS.has(spec) || BUILTINS.has(pkgOf(spec))) continue;
      if (spec.startsWith('.') || spec.startsWith('/')) {
        // relative import that leaves the package → internal edge
        const target = resolve(dirname(f), spec);
        // must point at a real file: import-looking text in fixtures/templates is ignored
        if (!target.startsWith(dir + sep) && existsAsModule(target)) {
          const targetPkg = pkgDirs.find((d) => target.startsWith(d + sep));
          internalEdges.push({
            from: name,
            to: targetPkg ? rel(targetPkg) : rel(target),
            via: 'relative-path',
            spec,
            file: r,
            role,
          });
        }
        continue;
      }
      const alias = aliases.find((a) => spec === a.alias || spec.startsWith(a.alias + '/'));
      if (alias) {
        if (!alias.target.startsWith(dir + sep) && alias.target !== dir) {
          const targetPkg = pkgDirs.find((d) => alias.target.startsWith(d + sep));
          internalEdges.push({ from: name, to: targetPkg ? rel(targetPkg) : rel(alias.target), via: 'tsconfig-alias', spec: alias.alias, file: r, role });
        }
        continue;
      }
      if (spec.startsWith('@/') || spec.startsWith('~/') || spec.startsWith('#')) continue;
      const dep = pkgOf(spec);
      // not declared and not resolvable → import-looking text in a fixture/template string
      if (!declared.has(dep) && !declared.has(`@types/${dep}`) && !resolvable(dep, dir)) continue;
      if (!usage.has(dep)) usage.set(dep, { prod: new Set(), test: new Set(), config: new Set(), staticProd: new Set() });
      usage.get(dep)[role].add(r);
      if (role === 'prod' && !dynamic) usage.get(dep).staticProd.add(r);
      if (!declared.has(dep) && !declared.has(`@types/${dep}`)) {
        if (!undeclared.has(dep)) undeclared.set(dep, new Set());
        undeclared.get(dep).add(r);
      }
    }
  }

  // which deps are referenced by scripts (bins) or config files
  const scripts = Object.values(pj.scripts ?? {}).join(' \n ');
  const binsOf = (dep) => {
    const p = readJson(join(nm, dep, 'package.json'));
    const own = !p?.bin ? [dep.split('/').pop()] : typeof p.bin === 'string' ? [p.name.split('/').pop()] : Object.keys(p.bin);
    return [...new Set([...own, ...(KNOWN_BINS[dep] ?? [])])];
  };
  const configText = ['tsconfig.json', 'vitest.config.ts', 'next.config.ts', 'next.config.mjs', 'postcss.config.mjs', 'tailwind.config.ts', '.dependency-cruiser.cjs', 'drizzle.config.ts', 'tsup.config.ts', 'playwright.config.ts', 'eslint.config.mjs']
    .map((f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : ''))
    .join('\n');

  const srcText = files.filter((f) => !TEST_FILE.test('/' + rel(f))).map((f) => readFileSync(f, 'utf8')).join('\n');
  // deps that a used dep lists as a peer (react-dom for next, testcontainers for @testcontainers/*)
  const peerOfUsed = new Map(); // dep → { by, range }
  const depOfUsed = new Map(); // dep → used dep that already depends on it
  for (const d of declared.values()) {
    if (!usage.has(d.name) || !existsSync(join(nm, d.name))) continue;
    const pj2 = readJson(join(realpathSync(join(nm, d.name)), 'package.json')) ?? {};
    for (const [peer, range] of Object.entries(pj2.peerDependencies ?? {})) if (!peerOfUsed.has(peer)) peerOfUsed.set(peer, { by: d.name, range });
    for (const dep of Object.keys(pj2.dependencies ?? {})) if (!depOfUsed.has(dep)) depOfUsed.set(dep, d.name);
  }
  /** Installed size of a dep's platform-specific optional packages (native binaries). */
  const nativeKbOf = (real) => {
    const opt = Object.keys(readJson(join(real, 'package.json'))?.optionalDependencies ?? {});
    let kb = 0;
    const containerNm = real.slice(0, real.lastIndexOf(sep + 'node_modules' + sep) + 13);
    for (const o of opt) {
      const cand = [join(containerNm, o), join(nm, o)].find((c) => existsSync(c));
      if (cand) kb += duKb(realpathSync(cand)) ?? 0;
    }
    return kb || null;
  };

  const deps = [];
  for (const d of declared.values()) {
    const u = usage.get(d.name) ?? { prod: new Set(), test: new Set(), config: new Set() };
    const typesFor = d.name.startsWith('@types/') ? d.name.slice(7).replace('__', '/') : null;
    const typesUsed = typesFor ? typesFor === 'node' || usage.has(typesFor) || declared.has(typesFor) : false;
    const inScripts = binsOf(d.name).some((b) => new RegExp(`(^|[\\s;&|(])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'm').test(scripts));
    const inConfig = configText.includes(d.name);
    const stringRef = !u.prod.size && (srcText.includes(`'${d.name}'`) || srcText.includes(`"${d.name}"`));
    const peerOf = peerOfUsed.get(d.name)?.by ?? null;
    const externalRef = binsOf(d.name).some((b) => repoScriptText.includes(`${name}/node_modules/.bin/${b}`)) || repoScriptText.includes(`${name}/node_modules/${d.name}`);
    const transitiveOf = depOfUsed.get(d.name) ?? null;
    let version = null;
    let sizeKb = null;
    let nativeKb = null;
    const pdir = join(nm, d.name);
    if (existsSync(pdir)) {
      const real = realpathSync(pdir);
      version = readJson(join(real, 'package.json'))?.version ?? null;
      sizeKb = duKb(real);
      nativeKb = nativeKbOf(real);
    }
    const prodFiles = u.prod.size;
    const refs = prodFiles + u.test.size + u.config.size + [inScripts, inConfig, typesUsed, stringRef, peerOf, externalRef].filter(Boolean).length;
    const importance =
      refs === 0
        ? 'unused?'
        : d.kind === 'prod' || d.kind === 'peer'
          ? prodFiles >= CORE_FILE_THRESHOLD || /(^|\s)(next|fastify)(\s|$)/.test(` ${d.name} `)
            ? 'core'
            : prodFiles > 0
              ? 'important'
              : 'supporting'
          : 'tooling';
    deps.push({
      name: d.name,
      kind: d.kind,
      range: d.range,
      installed: version,
      sizeKb,
      nativeKb,
      importance,
      usage: { prodFiles, lazyOnly: prodFiles > 0 && !(u.staticProd?.size), testFiles: u.test.size, configFiles: u.config.size, inScripts, inConfig, typesUsed, stringRef, peerOf, externalRef, transitiveOf },
      sampleFiles: [...u.prod, ...u.test].slice(0, 3),
    });

    // per-dep findings
    if (refs === 0 && !d.name.startsWith('@types/'))
      finding(
        transitiveOf
          ? { tier: 'P2', type: 'redundant-direct', package: name, dep: d.name, detail: `never referenced directly; already installed as a dependency of ${transitiveOf}. Remove unless the direct pin is deliberate` }
          : { tier: d.kind === 'prod' ? 'P1' : 'P2', type: 'unused-candidate', package: name, dep: d.name, detail: `declared in ${name}/package.json (${d.kind}) but no import, script bin, config, peer, string or repo-script reference found` },
      );
    if (d.kind === 'prod' && prodFiles === 0 && (u.test.size > 0 || u.config.size > 0) && !inScripts)
      finding({ tier: 'P2', type: 'misplaced-prod', package: name, dep: d.name, detail: `only used by tests/config (${[...u.test, ...u.config].slice(0, 2).join(', ')}); move to devDependencies` });
    if (d.kind === 'dev' && prodFiles > 0 && name !== 'client' && name !== 'e2e' && name !== 'evals')
      finding({ tier: 'P1', type: 'dev-used-at-runtime', package: name, dep: d.name, detail: `devDependency imported by production code (${[...u.prod].slice(0, 2).join(', ')}); a prod install would break` });
    if (installed && version === null && d.kind !== 'peer' && d.kind !== 'optional')
      finding({ tier: 'P1', type: 'not-installed', package: name, dep: d.name, detail: `declared but missing from ${name}/node_modules; run ${pm} install` });
    if (d.kind === 'prod' && sizeKb && sizeKb >= HEAVY_KB && prodFiles > 0 && prodFiles <= 2 && u.staticProd?.size)
      finding({ tier: 'P2', type: 'heavy-light-use', package: name, dep: d.name, detail: `${Math.round(sizeKb / 1024)} MB installed, statically imported by ${[...u.staticProd].join(', ')}. Check first whether that file is a re-export barrel (then many files use it) before suggesting lazy loading` });
  }
  for (const [dep, fs] of undeclared) {
    const onlyTests = [...fs].every((f) => TEST_FILE.test('/' + f) || CONFIG_FILE.test(f));
    finding({ tier: onlyTests ? 'P1' : 'P0', type: 'undeclared-import', package: name, dep, detail: `imported by ${[...fs].slice(0, 3).join(', ')} but not declared in ${name}/package.json (works only by hoisting/accident)` });
  }

  const nodeModulesKb = installed ? duKb(nm) : null;
  packages.push({
    name,
    packageManager: pm,
    lockfile: pm === 'pnpm' ? 'pnpm-lock.yaml' : pm === 'npm' ? 'package-lock.json' : pm === 'yarn' ? 'yarn.lock' : null,
    pnpmWorkspaceFile: workspaceFile,
    nodeModulesInstalled: installed,
    nodeModulesKb,
    counts: {
      prod: deps.filter((d) => d.kind === 'prod').length,
      dev: deps.filter((d) => d.kind === 'dev').length,
      peer: deps.filter((d) => d.kind === 'peer').length,
      sourceFiles: files.length,
    },
    aliases: [...new Map(aliases.map((a) => [a.alias, { alias: a.alias, target: rel(a.target) }])).values()],
    peerRequirements: Object.fromEntries([...peerOfUsed].map(([dep, v]) => [dep, v])),
    deps: deps.sort((a, b) => (b.sizeKb ?? -1) - (a.sizeKb ?? -1)),
  });
  if (!installed) finding({ tier: 'Info', type: 'not-installed-package', package: name, dep: null, detail: `${name}/node_modules missing: sizes and installed versions unknown (run ${pm} install in ${name}/)` });
}

// ---------- cross-package ----------
// collapse internal edges to unique from→to→via, keep counts + samples
const edgeMap = new Map();
for (const e of internalEdges) {
  const k = `${e.from}|${e.to}|${e.via}|${e.via === 'relative-path' ? e.spec : ''}`;
  if (!edgeMap.has(k)) edgeMap.set(k, { from: e.from, to: e.to, via: e.via, spec: e.spec, files: 0, prodFiles: 0, sample: e.file });
  const x = edgeMap.get(k);
  x.files++;
  if (e.role === 'prod') x.prodFiles++;
}
const edges = [...edgeMap.values()];
for (const e of edges.filter((e) => e.via === 'relative-path'))
  finding({ tier: e.prodFiles ? 'P0' : 'P1', type: 'deep-relative-import', package: e.from, dep: e.to, detail: `${e.sample} imports '${e.spec}' by relative path into ${e.to} (${e.files} file(s), ${e.prodFiles} production), bypassing its alias / public entry point` });

// version drift: same dep, different declared range or installed version across packages
const byDep = new Map();
for (const p of packages)
  for (const d of p.deps) {
    if (!byDep.has(d.name)) byDep.set(d.name, []);
    byDep.get(d.name).push({ package: p.name, range: d.range, installed: d.installed, kind: d.kind });
  }
const drift = [];
const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
for (const [dep, uses] of byDep) {
  if (uses.length < 2) continue;
  const versions = new Set(uses.map((u) => u.installed ?? u.range));
  const majors = new Set(uses.map((u) => (u.installed ?? u.range).replace(/^[^\d]*/, '').split('.')[0]));
  if (versions.size < 2) continue;
  // linked = packages that share source through aliases/relative imports: there a MAJOR
  // mismatch means one file is compiled against two incompatible versions
  const linkedUses = uses.filter((u) => linked.has(u.package) && u.kind !== 'dev');
  const linkedMajors = new Set(linkedUses.map((u) => (u.installed ?? u.range).replace(/^[^\d]*/, '').split('.')[0]));
  // a different major required by a peer of a used dep (evals: claude-agent-sdk needs zod ^4) is deliberate
  const majorOf = (u) => (u.installed ?? u.range).replace(/^[^\d]*/, '').split('.')[0];
  const counts = {};
  for (const u of uses) counts[majorOf(u)] = (counts[majorOf(u)] ?? 0) + 1;
  const majority = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const forced = uses
    .filter((u) => majorOf(u) !== majority)
    .map((u) => ({ u, req: packages.find((p) => p.name === u.package)?.peerRequirements?.[dep] }))
    .filter((x) => x.req);
  const peerForced = majors.size > 1 && linkedMajors.size <= 1 && forced.length === uses.filter((u) => majorOf(u) !== majority).length;
  drift.push({ dep, uses, majorMismatch: majors.size > 1, linkedMajorMismatch: linkedMajors.size > 1, peerForced });
  finding({
    tier: linkedMajors.size > 1 ? 'P0' : peerForced ? 'Info' : majors.size > 1 ? 'P1' : 'P2',
    type: 'version-drift',
    package: uses.map((u) => u.package).join(', '),
    dep,
    detail:
      uses.map((u) => `${u.package}: ${u.installed ?? u.range}`).join(' · ') +
      (majors.size > 1 ? ' (different MAJOR versions)' : '') +
      (peerForced ? `; deliberate: ${forced.map((x) => `${x.u.package} needs ${dep} ${x.req.range} as a peer of ${x.req.by}`).join(', ')}` : ''),
  });
}

// ---------- mermaid ----------
const id = (s) => s.replace(/[^A-Za-z0-9]/g, '_');
const lines = ['flowchart LR'];
lines.push('  classDef pkg fill:#e8f0fe,stroke:#3b6fd8,color:#111');
lines.push('  classDef core fill:#fde2e1,stroke:#c0392b,color:#111');
lines.push('  classDef important fill:#fff4d6,stroke:#c98a00,color:#111');
lines.push('  classDef supporting fill:#e6f4ea,stroke:#2e7d32,color:#111');
lines.push('  classDef tooling fill:#eeeeee,stroke:#888,color:#111');
lines.push('  classDef unused fill:#ffffff,stroke:#888,stroke-dasharray:4 3,color:#666');
const extNodes = new Set();
for (const p of packages) {
  lines.push(`  ${id('pkg_' + p.name)}["${p.name}<br/>${p.packageManager}${p.nodeModulesKb ? ' · ' + Math.round(p.nodeModulesKb / 1024) + ' MB' : ''}"]:::pkg`);
}
for (const e of edges) {
  const style = e.via === 'relative-path' ? '-. "relative ⚠" .->' : `== "${e.spec}" ==>`;
  lines.push(`  ${id('pkg_' + e.from)} ${style} ${id('pkg_' + e.to)}`);
}
for (const p of packages) {
  const pick = p.deps
    .filter((d) => d.kind === 'prod' || d.importance === 'unused?')
    .sort((a, b) => ({ core: 0, important: 1, 'unused?': 2, supporting: 3, tooling: 4 })[a.importance] - ({ core: 0, important: 1, 'unused?': 2, supporting: 3, tooling: 4 })[b.importance] || (b.sizeKb ?? 0) - (a.sizeKb ?? 0))
    .slice(0, TOP);
  for (const d of pick) {
    const multiMajor = drift.find((x) => x.dep === d.name && x.majorMismatch);
    const major = multiMajor ? (d.installed ?? d.range).replace(/^[^\d]*/, '').split('.')[0] : '';
    const nid = id('dep_' + d.name + (major ? '_v' + major : ''));
    if (!extNodes.has(nid)) {
      const cls = { core: 'core', important: 'important', 'unused?': 'unused', supporting: 'supporting' }[d.importance] ?? 'tooling';
      lines.push(`  ${nid}(["${d.name}${major ? ' ' + major : ''}"]):::${cls}`);
      extNodes.add(nid);
    }
    lines.push(`  ${id('pkg_' + p.name)} --> ${nid}`);
  }
}
const mermaid = lines.join('\n');

// ---------- output ----------
const tierOrder = { P0: 0, P1: 1, P2: 2, Info: 3 };
findings.sort((a, b) => tierOrder[a.tier] - tierOrder[b.tier]);
const result = {
  generatedAt: new Date().toISOString(),
  root: ROOT,
  note: 'sizeKb = the installed package folder only; nativeKb = its installed platform-specific optional packages (native binaries), add it for the real footprint. Transitive deps are not counted. importance: core | important | supporting | tooling | unused?. Findings are candidates: verify before recommending removal.',
  checks: ['undeclared-import', 'unused-candidate', 'redundant-direct', 'misplaced-prod', 'dev-used-at-runtime', 'not-installed', 'heavy-light-use (static imports only)', 'deep-relative-import', 'version-drift (linked / peer-forced aware)'],
  packages,
  internalEdges: edges,
  drift,
  findings,
  mermaid,
};
if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 2));
process.stdout.write(MERMAID_ONLY ? mermaid + '\n' : JSON.stringify(result, null, 2) + '\n');
