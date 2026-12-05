#!/usr/bin/env node
// Read-only stats for /workflow-retro --deep. Parses Claude Code transcripts of one session:
// ~/.claude/projects/<project-slug>/<session>.jsonl (main) and <session>/subagents/agent-*.jsonl
// (+ .meta.json). Prints per-agent tokens, cost, calls, tools, errors, duration, launch order,
// spawn overhead, the time split (agents vs waiting for the user) and files read by more than
// one participant. Outputs stats and short error snippets only, never transcript content.
//
// Usage: node session-stats.mjs [--session <id|path.jsonl>] [--project <dir>] [--since <ISO>] [--json]
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const asJson = args.includes("--json");
const projectRoot = opt("project") ?? process.cwd();
const since = opt("since") ? Date.parse(opt("since")) : 0;
const projDir = join(homedir(), ".claude", "projects", projectRoot.replace(/[^a-zA-Z0-9]/g, "-"));
const here = dirname(fileURLToPath(import.meta.url));

function fail(msg) {
  console.error(`session-stats: ${msg}`);
  process.exit(1);
}

function pickSession() {
  const s = opt("session");
  if (s && s.endsWith(".jsonl")) return s;
  if (s) return join(projDir, `${s}.jsonl`);
  if (!existsSync(projDir)) fail(`no transcripts dir: ${projDir}`);
  const files = readdirSync(projDir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => join(projDir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!files.length) fail(`no sessions in ${projDir}`);
  return files[0];
}

function readLines(file) {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

const snip = (v, n = 160) => String(typeof v === "string" ? v : JSON.stringify(v)).replace(/\s+/g, " ").slice(0, n);

// ---- pricing (references/pricing.json, USD per million tokens; longest model-id prefix wins) ----
const pricing = (() => {
  const p = join(here, "..", "references", "pricing.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
})();
function priceFor(model) {
  if (!pricing) return null;
  const key = Object.keys(pricing.models).filter((k) => model.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return key ? pricing.models[key] : null;
}
function costOf(u, model) {
  const base = priceFor(model);
  if (!base) return null;
  const prompt = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  let pr = base.long && prompt > base.long.threshold ? { ...base, ...base.long } : base;
  if (u.speed === "fast" && base.fast) pr = { ...pr, ...base.fast };
  const geo = u.inference_geo === "us" ? 1.1 : 1;
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5m = (u.cache_creation_input_tokens ?? 0) - w1h;
  return (geo * ((u.input_tokens ?? 0) * pr.input + w5m * pr.cache_write_5m + w1h * pr.cache_write_1h +
    (u.cache_read_input_tokens ?? 0) * pr.cache_read + (u.output_tokens ?? 0) * pr.output)) / 1e6;
}

// ---- per-transcript stats ----
function stats(file, { sidechain }) {
  const rows = readLines(file).filter((r) => (sidechain ? true : !r.isSidechain));
  const seen = new Set();
  const s = {
    start: null, end: null, calls: 0, models: new Set(), cost: 0, unpriced: new Set(),
    input: 0, cache_write: 0, cache_read: 0, output: 0, spawn_overhead: null,
    tools: {}, errors: 0, error_samples: [], hook_denials: 0, reads: new Set(), first_prompt: null,
    human_turns: [], last_assistant_ts: [], ask_waits: 0, pendingAsk: new Map(),
  };
  for (const r of rows) {
    const ts = r.timestamp ? Date.parse(r.timestamp) : NaN;
    if (since && ts < since) continue;
    if (!Number.isNaN(ts)) {
      s.start = s.start === null ? ts : Math.min(s.start, ts);
      s.end = s.end === null ? ts : Math.max(s.end, ts);
    }
    const m = r.message;
    if (r.type === "assistant" && m) {
      s.last_assistant_ts.push(ts);
      if (m.id && !seen.has(m.id) && m.usage) {
        seen.add(m.id);
        s.calls++;
        const u = m.usage;
        if (m.model) s.models.add(m.model);
        if (s.spawn_overhead === null) {
          s.spawn_overhead = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        }
        s.input += u.input_tokens ?? 0;
        s.cache_write += u.cache_creation_input_tokens ?? 0;
        s.cache_read += u.cache_read_input_tokens ?? 0;
        s.output += u.output_tokens ?? 0;
        const c = m.model ? costOf(u, m.model) : null;
        if (c === null) s.unpriced.add(m.model ?? "?");
        else s.cost += c;
      }
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c.type !== "tool_use") continue;
        s.tools[c.name] = (s.tools[c.name] ?? 0) + 1;
        if (c.name === "AskUserQuestion") s.pendingAsk.set(c.id, ts);
        if (c.name === "Read" && c.input?.file_path) s.reads.add(c.input.file_path);
        // Agents often read with cat/sed/head/grep; take path-like tokens of read commands (heuristic).
        if (c.name === "Bash" && /\b(cat|sed|head|tail|grep|jq|wc)\b/.test(c.input?.command ?? "")) {
          const cmd = c.input.command.replace(/\b(?:node|python3?|bash|sh)\s+(?:-\S+\s+)*\S+/g, "");
          for (const p of (cmd.match(/[\w./@[\]-]+\.(?:md|tsx?|jsx?|mjs|json|py|sql|ya?ml)\b/g) ?? [])) {
            if (!p.includes("*")) s.reads.add(p.replace(/^\.\//, ""));
          }
        }
      }
    }
    if (r.type === "user" && m) {
      if (s.first_prompt === null && typeof m.content === "string") s.first_prompt = snip(m.content, 200);
      if (r.origin?.kind === "human") s.human_turns.push(ts);
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c.type !== "tool_result") continue;
        if (s.pendingAsk.has(c.tool_use_id)) {
          s.ask_waits += ts - s.pendingAsk.get(c.tool_use_id);
          s.pendingAsk.delete(c.tool_use_id);
        }
        if (c.is_error !== true) continue;
        s.errors++;
        const text = snip(c.content);
        if (/hook error|blocked|denied/i.test(text)) s.hook_denials++;
        if (s.error_samples.length < 3) s.error_samples.push(text);
      }
    }
  }
  return s;
}

// ---- agent definition overhead: preloaded skills from .claude/agents/<type>.md frontmatter ----
function agentDefinition(type) {
  const p = join(projectRoot, ".claude", "agents", `${type}.md`);
  if (!existsSync(p)) return null;
  const text = readFileSync(p, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const skills = [...(fm.match(/^skills:\n((?:\s+-\s+.+\n?)+)/m)?.[1] ?? "").matchAll(/-\s+(\S+)/g)].map((x) => x[1]);
  const approx = (b) => Math.round(b / 4);
  const skillTok = skills.map((sk) => {
    const sp = join(projectRoot, ".claude", "skills", sk, "SKILL.md");
    return { skill: sk, approx_tokens: existsSync(sp) ? approx(statSync(sp).size) : null };
  });
  return { agent_md_approx_tokens: approx(statSync(p).size), preloaded_skills: skillTok };
}

// ---- assemble ----
const fmtMin = (ms) => `${(ms / 60000).toFixed(1)}m`;
const dur = (s) => (s.start === null ? 0 : s.end - s.start);
const total = (s) => s.input + s.cache_write + s.cache_read + s.output;
const cacheHit = (s) => {
  const inp = s.input + s.cache_write + s.cache_read;
  return inp ? `${Math.round((100 * s.cache_read) / inp)}%` : "—";
};

const mainFile = pickSession();
const sessionId = basename(mainFile, ".jsonl");
const subDir = join(projDir, sessionId, "subagents");
const main = { id: "main", type: "main session", description: "orchestrator", ...stats(mainFile, { sidechain: false }) };
const agents = existsSync(subDir)
  ? readdirSync(subDir).filter((f) => f.endsWith(".jsonl")).map((f) => {
      const id = f.replace(/^agent-|\.jsonl$/g, "");
      const metaPath = join(subDir, f.replace(/\.jsonl$/, ".meta.json"));
      const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : {};
      return {
        id, type: meta.agentType ?? "?", description: meta.description ?? "", finished: meta.finished,
        ...stats(join(subDir, f), { sidechain: true }),
      };
    }).filter((a) => a.calls > 0).sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
  : [];

// Files read by more than one participant (duplicated context).
const readers = new Map();
for (const p of [main, ...agents]) for (const f of p.reads) readers.set(f, [...(readers.get(f) ?? []), p.type]);
const dupReads = [...readers].filter(([, who]) => who.length > 1)
  .map(([file, who]) => ({ file: file.replace(projectRoot + "/", ""), readers: who }))
  .sort((a, b) => b.readers.length - a.readers.length);

// Time split: agents' union vs serial sum (parallelism), and the main session waiting for the user.
const intervals = agents.filter((a) => a.start !== null).map((a) => [a.start, a.end]).sort((a, b) => a[0] - b[0]);
let union = 0, curS = null, curE = null, maxPar = 0;
for (const [s, e] of intervals) {
  if (curE === null || s > curE) {
    if (curE !== null) union += curE - curS;
    curS = s; curE = e;
  } else curE = Math.max(curE, e);
  maxPar = Math.max(maxPar, intervals.filter(([s2, e2]) => s2 <= s && e2 >= s).length);
}
if (curE !== null) union += curE - curS;
const serial = intervals.reduce((a, [s, e]) => a + (e - s), 0);
let promptWait = 0;
for (const t of main.human_turns.slice(1)) {
  const prev = main.last_assistant_ts.filter((x) => x < t).pop();
  if (prev !== undefined) promptWait += t - prev;
}
const wall = dur(main);
const timing = {
  wall: fmtMin(wall),
  agents_union: fmtMin(union),
  agents_serial_sum: fmtMin(serial),
  parallel_saving: fmtMin(serial - union),
  max_parallel_agents: maxPar,
  waiting_for_user: fmtMin(promptWait + main.ask_waits),
  waiting_for_user_detail: { between_turns: fmtMin(promptWait), in_questions: fmtMin(main.ask_waits) },
  human_turns: main.human_turns.length,
  note: "waiting_for_user includes time the user spent away; agents_union may overlap user waits (background agents)",
};

const all = [main, ...agents];
const sum = all.reduce((acc, p) => {
  for (const k of ["calls", "input", "cache_write", "cache_read", "output", "errors", "hook_denials", "cost"]) acc[k] += p[k];
  return acc;
}, { calls: 0, input: 0, cache_write: 0, cache_read: 0, output: 0, errors: 0, hook_denials: 0, cost: 0 });
const unpriced = [...new Set(all.flatMap((p) => [...p.unpriced]))];

const defs = new Map();
const out = {
  session: sessionId,
  agents_launched: agents.length,
  totals: {
    ...sum, cost_usd: Number(sum.cost.toFixed(2)), total: total(sum), cache_hit: cacheHit(sum),
    pricing: pricing ? `${pricing.source} (updated ${pricing.updated})` : "no references/pricing.json",
    unpriced_models: unpriced,
  },
  timing,
  participants: all.map((p) => {
    if (p !== main && !defs.has(p.type)) defs.set(p.type, agentDefinition(p.type));
    return {
      order: p === main ? 0 : agents.indexOf(p) + 1, id: p.id, type: p.type, description: p.description,
      start: p.start ? new Date(p.start).toISOString() : null, duration: fmtMin(dur(p)), calls: p.calls,
      models: [...p.models], input: p.input, cache_write: p.cache_write, cache_read: p.cache_read,
      output: p.output, total: total(p), cost_usd: Number(p.cost.toFixed(2)), cache_hit: cacheHit(p),
      spawn_overhead: p.spawn_overhead, tools: p.tools, errors: p.errors, hook_denials: p.hook_denials,
      error_samples: p.error_samples, first_prompt: p.first_prompt,
    };
  }),
  agent_definitions: Object.fromEntries(defs),
  duplicated_reads: dupReads.slice(0, 20),
};
delete out.totals.cost;

if (asJson) {
  console.log(JSON.stringify(out, null, 2));
} else {
  const n = (x) => x.toLocaleString("en-US");
  const usd = (x) => (pricing ? `$${x.toFixed(2)}` : "—");
  console.log(`Session ${sessionId} · agents launched: ${agents.length} · total tokens: ${n(out.totals.total)} ` +
    `(in ${n(sum.input)}, cache write ${n(sum.cache_write)}, cache read ${n(sum.cache_read)}, out ${n(sum.output)}) · ` +
    `cost ${usd(sum.cost)}${unpriced.length ? ` (unpriced: ${unpriced.join(", ")})` : ""} · cache hit ${out.totals.cache_hit} · ` +
    `tool errors ${sum.errors} (hook denials ${sum.hook_denials})`);
  console.log(`Time · wall ${timing.wall} · agents ${timing.agents_union} (serial ${timing.agents_serial_sum}, ` +
    `parallel saving ${timing.parallel_saving}, max ${maxPar} at once) · waiting for user ${timing.waiting_for_user} ` +
    `over ${timing.human_turns} turns + questions\n`);
  console.log("| # | Agent | Description | Start | Dur | Calls | Total tok | Out tok | Cost | Cache hit | Spawn overhead | Top tools | Errors |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const p of out.participants) {
    const tools = Object.entries(p.tools).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}×${v}`).join(", ");
    console.log(`| ${p.order} | ${p.type} | ${p.description} | ${p.start?.slice(11, 19) ?? "—"} | ${p.duration} | ${p.calls} | ` +
      `${n(p.total)} | ${n(p.output)} | ${usd(p.cost_usd)} | ${p.cache_hit} | ${p.spawn_overhead === null ? "—" : n(p.spawn_overhead)} | ` +
      `${tools || "—"} | ${p.errors}${p.hook_denials ? ` (${p.hook_denials} hook)` : ""} |`);
  }
  if (defs.size) {
    console.log("\nAgent definitions (≈ tokens, bytes/4):");
    for (const [type, d] of defs) {
      if (!d) continue;
      const sk = d.preloaded_skills.map((x) => `${x.skill} ≈${x.approx_tokens ?? "?"}`).join(", ");
      console.log(`- ${type}: agent.md ≈${d.agent_md_approx_tokens}; preloaded skills: ${sk || "none"}`);
    }
  }
  const errs = out.participants.filter((p) => p.error_samples.length);
  if (errs.length) {
    console.log("\nError samples:");
    for (const p of errs) for (const e of p.error_samples) console.log(`- ${p.type}: ${e}`);
  }
  if (dupReads.length) {
    console.log("\nFiles read by several participants (top 20):");
    for (const d of out.duplicated_reads) console.log(`- ${d.file} — ${d.readers.join(", ")}`);
  }
}
