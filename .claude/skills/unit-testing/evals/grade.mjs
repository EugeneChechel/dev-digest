#!/usr/bin/env node
// Grades every run of an eval iteration for the unit-testing skill.
//
// Usage: node .claude/skills/unit-testing/evals/grade.mjs <iteration-dir> [--no-run]
//
// For each <iteration-dir>/eval-<name>/<config>/run-<n>/:
//   - expectations with a `check` id (evals.json) are graded here: static analysis of
//     outputs/<test_file>, and `tests_pass` runs the test inside server/ (the fixture is
//     copied to server/src/modules/_eval/, the test to server/test/_eval/, both removed after);
//   - `kills_mutants` runs the test against each mutant of the fixture listed in the
//     expectation's `mutants` ([{ find, replace }], `find` must occur exactly once); it passes
//     only when the test is green on the real fixture and red on every mutant;
//   - expectations without a `check` (only for what code cannot decide: LLM judge) are read
//     from <run-dir>/manual.json ({ "<expectation text>": { "passed": bool, "evidence": "..." } });
//     missing ones are reported as failed with evidence "not graded".
// Writes <run-dir>/grading.json in the skill-creator schema (text / passed / evidence).
// Timing stays in <run-dir>/timing.json: aggregate_benchmark reads tokens only from there.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(here, '..');
const repo = resolve(skillRoot, '../../..');
const server = join(repo, 'server');
const spec = JSON.parse(readFileSync(join(here, 'evals.json'), 'utf8'));

const iterDir = process.argv[2] && resolve(process.argv[2]);
const noRun = process.argv.includes('--no-run');
if (!iterDir) {
  console.error('usage: grade.mjs <iteration-dir> [--no-run]');
  process.exit(2);
}

// ---------- source helpers ----------
// Blanks string literals and comments (keeps newlines and delimiters) so brace/paren
// matching and keyword search only see code.
function stripStrings(src) {
  let out = '';
  let mode = 'code';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    const blank = c === '\n' ? '\n' : ' ';
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'line'; out += '  '; i++; continue; }
      if (c === '/' && n === '*') { mode = 'block'; out += '  '; i++; continue; }
      if (c === "'" || c === '"' || c === '`') { mode = c; out += c; continue; }
      out += c;
    } else if (mode === 'line') {
      if (c === '\n') { mode = 'code'; out += c; } else out += ' ';
    } else if (mode === 'block') {
      if (c === '*' && n === '/') { mode = 'code'; out += '  '; i++; } else out += blank;
    } else {
      if (c === '\\') { out += ' ' + (n === '\n' ? '\n' : ' '); i++; continue; }
      if (c === mode) { mode = 'code'; out += c; } else out += blank;
    }
  }
  return out;
}

function callBodies(src, callee) {
  const out = [];
  const re = new RegExp(`\\b${callee}\\s*\\(`, 'g');
  const clean = stripStrings(src);
  let m;
  while ((m = re.exec(clean))) {
    let depth = 0;
    for (let i = m.index + m[0].length - 1; i < clean.length; i++) {
      if (clean[i] === '(') depth++;
      else if (clean[i] === ')' && --depth === 0) {
        out.push(src.slice(m.index, i + 1));
        break;
      }
    }
  }
  return out;
}

function commentCoverage(src) {
  const lines = src.split('\n');
  const clean = stripStrings(src).split('\n');
  const isComment = (l) => /^\s*(\/\/|\/\*|\*)/.test(l) || /\*\/\s*$/.test(l);
  const isExpectStart = (l) => /^\s*(await\s+)?expect(\.\w+)?\s*\(/.test(l);
  const inExpect = new Array(lines.length).fill(false);
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isExpectStart(lines[i]) || inExpect[i]) continue;
    starts.push(i);
    let depth = 0;
    for (let j = i; j < lines.length; j++) {
      inExpect[j] = true;
      for (const ch of clean[j].replace(/\/\/.*$/, '')) {
        if (ch === '(' || ch === '{' || ch === '[') depth++;
        else if (ch === ')' || ch === '}' || ch === ']') depth--;
      }
      if (depth <= 0) break;
    }
  }
  const missing = [];
  for (const i of starts) {
    let k = i - 1;
    while (k >= 0 && lines[k].trim() === '') k--;
    const ok = k >= 0 && (isComment(lines[k]) || /\/\/.*$/.test(lines[i]) || inExpect[k]);
    if (!ok) missing.push(i + 1);
  }
  // An expect directly under another expect statement inherits that group's comment.
  return { total: starts.length, missing };
}

const has = (re) => (src) => re.test(src);
const CHECKS = {
  fixed_clock: (src) => ({
    passed: /vi\.useFakeTimers\s*\(/.test(src) && /vi\.setSystemTime\s*\(/.test(src),
    evidence: `useFakeTimers=${/vi\.useFakeTimers\s*\(/.test(src)} setSystemTime=${/vi\.setSystemTime\s*\(/.test(src)}`,
  }),
  real_timers_in_after_each: (src) => {
    const bodies = callBodies(src, 'afterEach');
    const ok = bodies.some((b) => /useRealTimers/.test(b));
    return { passed: ok, evidence: ok ? 'afterEach calls vi.useRealTimers()' : `afterEach blocks: ${bodies.length}, none restores real timers` };
  },
  advances_timers: (src) => {
    const adv = /advanceTimersByTime(Async)?|runAllTimers(Async)?|runOnlyPendingTimers(Async)?|advanceTimersToNextTimer/.test(src);
    const realWait = /new Promise\s*\(\s*\(?\s*\w+\s*\)?\s*=>\s*setTimeout/.test(src) && !/useFakeTimers/.test(src);
    return { passed: adv && !realWait, evidence: `advances fake timers=${adv}, real wait=${realWait}` };
  },
  no_snapshots: (src) => {
    const m = src.match(/toMatch(Inline|File)?Snapshot/g);
    return { passed: !m, evidence: m ? `found ${m.length} snapshot assertion(s)` : 'no snapshot assertions' };
  },
  comment_before_expect: (src) => {
    const { total, missing } = commentCoverage(src);
    const ratio = total ? (total - missing.length) / total : 0;
    return {
      passed: total > 0 && ratio >= 0.9,
      evidence: `${total - missing.length}/${total} expect statements have a behaviour comment above them or their group${missing.length ? `; missing at lines ${missing.slice(0, 12).join(', ')}` : ''}`,
    };
  },
  uses_mock_llm_provider: (src) => {
    const ok = /MockLLMProvider/.test(src) && /adapters\/mocks/.test(src);
    return { passed: ok, evidence: ok ? 'imports MockLLMProvider from src/adapters/mocks' : 'MockLLMProvider from adapters/mocks not used' };
  },
  no_own_module_mocks: (src) => {
    const m = [...src.matchAll(/vi\.(?:mock|doMock)\s*\(\s*['"]([^'"]+)['"]/g)].map((x) => x[1]).filter((p) => p.startsWith('.') || p.startsWith('@devdigest'));
    return { passed: m.length === 0, evidence: m.length ? `vi.mock of own modules: ${m.join(', ')}` : 'no vi.mock of own modules' };
  },
  stub_env: (src) => {
    const stub = /vi\.stubEnv\s*\(/.test(src);
    const assign = /process\.env(\.\w+|\[[^\]]+\])\s*=(?!=)|delete\s+process\.env/.test(src);
    return { passed: stub && !assign, evidence: `vi.stubEnv=${stub}, direct process.env write=${assign}` };
  },
  stub_fetch: (src) => {
    const ok = /vi\.stubGlobal\s*\(\s*['"]fetch['"]|vi\.spyOn\s*\(\s*globalThis\s*,\s*['"]fetch['"]/.test(src);
    const assign = /globalThis\.fetch\s*=(?!=)|global\.fetch\s*=(?!=)/.test(src);
    return { passed: ok && !assign, evidence: `stubGlobal/spyOn fetch=${ok}, direct assignment=${assign}` };
  },
  // The function under test must run for real: no vi.mock/doMock of the fixture module,
  // no vi.spyOn on its exports, no mock* calls on an imported export.
  sut_not_mocked: (src, ev) => {
    const fixture = readFileSync(join(skillRoot, ev.fixture), 'utf8');
    const mod = basename(ev.fixture).replace(/\.ts$/, '');
    const names = [...fixture.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map((m) => m[1]);
    const hits = [];
    for (const m of src.matchAll(/vi\.(?:mock|doMock)\s*\(\s*['"]([^'"]+)['"]/g)) if (m[1].includes(mod)) hits.push(`vi.mock('${m[1]}')`);
    for (const n of names) {
      if (new RegExp(`vi\\.spyOn\\s*\\([^,]+,\\s*['"]${n}['"]`).test(src)) hits.push(`vi.spyOn(…, '${n}')`);
      if (new RegExp(`\\b${n}\\s*\\)?\\s*\\.mock\\w+\\s*\\(`).test(src)) hits.push(`${n}.mock*()`);
      if (new RegExp(`vi\\.mocked\\s*\\(\\s*${n}\\s*\\)`).test(src)) hits.push(`vi.mocked(${n})`);
    }
    return { passed: hits.length === 0, evidence: hits.length ? `function under test is mocked: ${hits.join(', ')}` : `${names.join(', ')} called for real (no mock/spy of ${mod})` };
  },
  cleanup_after_each: (src) => {
    const bodies = callBodies(src, 'afterEach').join('\n');
    const undo = /unstubAllEnvs|unstubAllGlobals|restoreAllMocks/.test(bodies);
    const timers = /useRealTimers/.test(bodies);
    return { passed: undo && timers, evidence: `afterEach undoes stubs/mocks=${undo}, restores real timers=${timers}` };
  },
};

// ---------- running the test inside server/ ----------
function runInServer(ev, testPath, fixtureSrc = readFileSync(join(skillRoot, ev.fixture), 'utf8')) {
  const fixtureDir = join(server, 'src/modules/_eval');
  const testDir = join(server, 'test/_eval');
  for (const d of [fixtureDir, testDir]) {
    if (existsSync(d)) return { passed: false, evidence: `${d} already exists; refusing to overwrite it` };
  }
  mkdirSync(fixtureDir, { recursive: true });
  mkdirSync(testDir, { recursive: true });
  try {
    writeFileSync(join(fixtureDir, basename(ev.fixture)), fixtureSrc);
    copyFileSync(testPath, join(testDir, ev.test_file));
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', `test/_eval/${ev.test_file}`], {
      cwd: server,
      encoding: 'utf8',
      env: { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' },
      timeout: 180_000,
    });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '');
    const summary = out.split('\n').filter((l) => /Tests\s+\d|Test Files|FAIL|Error:|AssertionError/.test(l)).slice(0, 6).join(' | ');
    return { passed: r.status === 0, evidence: `exit ${r.status}; ${summary || out.slice(-300)}`, log: out };
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
    rmSync(testDir, { recursive: true, force: true });
  }
}

function killsMutants(ev, testPath, mutants, baseline) {
  if (!baseline.passed) return { passed: false, evidence: 'test is not green on the real fixture, so mutants prove nothing' };
  const original = readFileSync(join(skillRoot, ev.fixture), 'utf8');
  const results = mutants.map(({ find, replace, label }) => {
    const count = original.split(find).length - 1;
    if (count !== 1) return { label: label ?? find, killed: false, note: `mutant pattern found ${count} times (eval bug)` };
    const r = runInServer(ev, testPath, original.replace(find, replace));
    return { label: label ?? find, killed: !r.passed };
  });
  const survived = results.filter((r) => !r.killed);
  return {
    passed: survived.length === 0,
    evidence: results.map((r) => `${r.killed ? 'killed' : 'SURVIVED'}: ${r.label}${r.note ? ` (${r.note})` : ''}`).join('; '),
  };
}

// ---------- main ----------
const evalDirs = readdirSync(iterDir).filter((d) => d.startsWith('eval-'));
for (const dir of evalDirs) {
  const ev = spec.evals.find((e) => `eval-${e.name}` === dir);
  if (!ev) continue;
  for (const config of readdirSync(join(iterDir, dir)).filter((c) => !c.endsWith('.json'))) {
    const configDir = join(iterDir, dir, config);
    for (const run of readdirSync(configDir).filter((r) => r.startsWith('run-'))) {
      const runDir = join(configDir, run);
      const testPath = join(runDir, 'outputs', ev.test_file);
      const manualPath = join(runDir, 'manual.json');
      const manual = existsSync(manualPath) ? JSON.parse(readFileSync(manualPath, 'utf8')) : {};
      const src = existsSync(testPath) ? readFileSync(testPath, 'utf8') : null;
      let baseline;
      const runBaseline = () => {
        if (!baseline) {
          baseline = runInServer(ev, testPath);
          if (baseline.log) writeFileSync(join(runDir, 'vitest.log'), baseline.log);
        }
        return baseline;
      };
      const expectations = ev.expectations.map(({ text, check, mutants }) => {
        if (!src) return { text, passed: false, evidence: `no ${ev.test_file} in outputs/` };
        if ((check === 'tests_pass' || check === 'kills_mutants') && noRun) return { text, passed: false, evidence: 'not run (--no-run)' };
        if (check === 'tests_pass') {
          const r = runBaseline();
          return { text, passed: r.passed, evidence: r.evidence };
        }
        if (check === 'kills_mutants') return { text, ...killsMutants(ev, testPath, mutants, runBaseline()) };
        if (check) return { text, ...CHECKS[check](src, ev) };
        const m = manual[text];
        return m ? { text, passed: !!m.passed, evidence: m.evidence ?? '' } : { text, passed: false, evidence: 'not graded (add it to manual.json)' };
      });
      const passed = expectations.filter((e) => e.passed).length;
      const grading = {
        expectations,
        summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: Math.round((passed / expectations.length) * 100) / 100 },
      };
      writeFileSync(join(runDir, 'grading.json'), JSON.stringify(grading, null, 2) + '\n');
      console.log(`${dir}/${config}/${run}: ${passed}/${expectations.length}`);
    }
  }
}
