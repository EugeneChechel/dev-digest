#!/usr/bin/env node
// Scaffolds an eval iteration for the unit-testing skill and prints one executor
// prompt per run (with_skill / without_skill), ready to hand to a subagent.
//
// Usage: node .claude/skills/unit-testing/evals/prepare.mjs <iteration-dir> [--ids 1,3] [--runs 1]
// Layout: <iteration-dir>/eval-<name>/<config>/run-<n>/outputs/  (skill-creator aggregate layout)
// Writes <iteration-dir>/prompts.json: [{ eval, config, run, outputs, prompt }].
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(here, '..');
const repo = resolve(skillRoot, '../../..');
const spec = JSON.parse(readFileSync(resolve(here, 'evals.json'), 'utf8'));

const args = process.argv.slice(2);
const iterDir = args[0] && !args[0].startsWith('--') ? resolve(args[0]) : null;
if (!iterDir) {
  console.error('usage: prepare.mjs <iteration-dir> [--ids 1,3] [--runs N]');
  process.exit(2);
}
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const ids = opt('--ids')?.split(',').map(Number);
const runs = Number(opt('--runs') ?? 1);
const configs = ['with_skill', 'without_skill'];

const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const prompts = [];

for (const ev of spec.evals.filter((e) => !ids || ids.includes(e.id))) {
  const evalDir = resolve(iterDir, `eval-${ev.name}`);
  mkdirSync(evalDir, { recursive: true });
  writeFileSync(
    resolve(evalDir, 'eval_metadata.json'),
    JSON.stringify(
      { eval_id: ev.id, eval_name: ev.name, prompt: ev.prompt, assertions: ev.expectations.map((x) => x.text) },
      null,
      2,
    ) + '\n',
  );
  const fixtureFile = basename(ev.fixture);
  for (const config of configs) {
    for (let run = 1; run <= runs; run++) {
      const outputs = resolve(evalDir, config, `run-${run}`, 'outputs');
      mkdirSync(outputs, { recursive: true });
      const vars = {
        repo,
        outputs,
        fixture_path: resolve(skillRoot, ev.fixture),
        fixture_file: fixtureFile,
        fixture_module: fixtureFile.replace(/\.ts$/, ''),
        test_file: ev.test_file,
        skill_path: resolve(skillRoot, 'SKILL.md'),
      };
      const parts = [`Task: ${ev.prompt}`, '', fill(spec.harness.executor_instructions, vars)];
      parts.push('', fill(config === 'with_skill' ? spec.harness.skill_instruction : spec.harness.baseline_instruction, vars));
      prompts.push({ eval: ev.name, config, run, outputs, prompt: parts.join('\n') });
    }
  }
}

writeFileSync(resolve(iterDir, 'prompts.json'), JSON.stringify(prompts, null, 2) + '\n');
console.log(`prepared ${prompts.length} runs in ${iterDir}`);
