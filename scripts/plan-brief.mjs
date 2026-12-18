#!/usr/bin/env node
// Cut a Development Plan into a brief for one agent run, so the agent does not read the whole plan.
//   node scripts/plan-brief.mjs <plan.md> <from>-<to> > .claude/runs/<slug>/brief-A.md
// Keeps: header, every section except "Кроки", only steps <from>..<to> in full, other steps as titles.
// Sections that only planning needs (see SKIP) become a title with a pointer to the plan.
import { readFileSync } from "node:fs";

const [plan, range] = process.argv.slice(2);
const m = /^(\d+)(?:-(\d+))?$/.exec(range ?? "");
if (!plan || !m) {
  console.error("usage: scripts/plan-brief.mjs <plan.md> <from>-<to>");
  process.exit(2);
}
const from = Number(m[1]);
const to = Number(m[2] ?? m[1]);
const SKIP = /Аналіз вимог|Режим виконання|Тест-план|Передача іншим агентам/;

const parts = readFileSync(plan, "utf8").split(/^(?=## )/m);
let found = 0;
const out = parts.map((part) => {
  const title = part.split("\n", 1)[0];
  if (title.startsWith("## ") && SKIP.test(title)) return `${title}\n_Опущено, див. ${plan}._\n\n`;
  if (!/^## .*Кроки/.test(title)) return part;
  return part
    .split(/^(?=### Крок )/m)
    .map((step) => {
      const n = Number(/^### Крок (\d+)/.exec(step)?.[1]);
      if (!n) return step;
      if (n < from || n > to) return `${step.split("\n", 1)[0]} _(інший запуск)_\n`;
      found += 1;
      return step;
    })
    .join("");
});
if (found !== to - from + 1) {
  console.error(`expected ${to - from + 1} steps, found ${found}`);
  process.exit(1);
}
process.stdout.write(`<!-- Generated from ${plan}, steps ${from}-${to}. Do not edit. -->\n` + out.join(""));
