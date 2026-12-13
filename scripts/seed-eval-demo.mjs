#!/usr/bin/env node
// Seed the curated L06 demo eval set (PR #12 notify module: 7 planted issues as must_find,
// 3 decoys as must_not_flag) into one agent through the Case Editor endpoint.
// Idempotent: a case whose name already exists in the agent's set is skipped. No model call.
//
//   node scripts/seed-eval-demo.mjs [--agent "Security Reviewer"] [--api http://localhost:3001]
//
// Demo-only: lives on the demo branch (PR #12), never on main.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const api = opt('api', process.env.API_BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const agentName = opt('agent', 'Security Reviewer');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { cases } = JSON.parse(readFileSync(join(root, 'evals/demo/eval-pipeline-cases.json'), 'utf8'));

async function call(method, path, body) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json?.error?.message ?? text}`);
  return json;
}

const agents = await call('GET', '/agents');
const agent = agents.find((a) => a.name === agentName);
if (!agent) {
  console.error(`No agent named "${agentName}". Agents: ${agents.map((a) => a.name).join(', ')}`);
  process.exit(1);
}
const existing = new Set((await call('GET', `/agents/${agent.id}/eval-cases`)).cases.map((c) => c.name));

let added = 0;
for (const c of cases) {
  if (existing.has(c.name)) {
    console.log(`skip  ${c.name} (already in the set)`);
    continue;
  }
  const confirm = c.expectations.some((e) => e.kind === 'must_not_flag');
  await call('POST', `/agents/${agent.id}/eval-cases/manual`, { ...c, ...(confirm ? { confirm_must_not_flag: true } : {}) });
  console.log(`add   ${c.name}`);
  added++;
}
const after = await call('GET', `/agents/${agent.id}/eval-cases`);
console.log(`\n${agentName}: +${added} cases → ${after.cases.length} in eval set d${after.dataset_version}`);
console.log(`Open ${api.replace(':3001', ':3000')}/agents/${agent.id}?tab=evals and press "Run all evals".`);
