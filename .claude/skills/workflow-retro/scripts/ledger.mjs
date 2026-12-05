#!/usr/bin/env node
// Read-only queries over docs/retro/ledger.md for /workflow-retro. Every ledger entry carries one
// machine-readable line `<!-- retro-data {...} -->` (schema: references/ledger-format.md).
//
// Usage: node ledger.mjs <command> [--workflow <name>] [--last <n>] [--file <ledger.md>] [--json]
//   followups   open proposals of earlier entries + whether their target file changed since (git)
//   scorecards  per agent type: runs, avg tokens / duration / tool uses / spawn overhead, rework & blocked share
//   reviewers   per reviewer: accepted / rejected / deferred findings and precision
//   trend       per entry: tokens, cost, time split, scores (oldest → newest)
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = opt("file") ?? "docs/retro/ledger.md";
const workflow = opt("workflow");
const last = Number(opt("last") ?? 0);
const asJson = args.includes("--json");

if (!["followups", "scorecards", "reviewers", "trend"].includes(cmd)) {
  console.error("usage: ledger.mjs followups|scorecards|reviewers|trend [--workflow W] [--last N] [--json]");
  process.exit(2);
}
if (!existsSync(file)) {
  console.log(asJson ? "[]" : `no ledger at ${file} — first retro`);
  process.exit(0);
}

const entries = [...readFileSync(file, "utf8").matchAll(/<!--\s*retro-data\s+(\{.*?\})\s*-->/g)]
  .map((m, i) => {
    try {
      return JSON.parse(m[1]);
    } catch {
      console.error(`ledger.mjs: entry #${i + 1} has invalid retro-data JSON, skipped`);
      return null;
    }
  })
  .filter(Boolean);
let scoped = workflow ? entries.filter((e) => e.workflow === workflow) : entries;
if (last > 0) scoped = scoped.slice(-last);

const ref = (e, p) => `${e.date}/${e.workflow}/${e.slug}#${p.id}`;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x) => (x === null ? "—" : Math.round(x * 10) / 10);
const print = (rows, md) => console.log(asJson ? JSON.stringify(rows, null, 2) : md(rows));
const table = (head, rows) =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

function gitChanges(target, sinceDate) {
  try {
    const log = execFileSync("git", ["log", `--since=${sinceDate}`, "--format=%h %s", "--", target], { encoding: "utf8" })
      .trim().split("\n").filter(Boolean);
    const dirty = execFileSync("git", ["status", "--porcelain", "--", target], { encoding: "utf8" }).trim();
    return { commits: log.slice(0, 3), uncommitted: dirty.length > 0 };
  } catch {
    return { commits: [], uncommitted: false, error: "git failed or target missing" };
  }
}

if (cmd === "followups") {
  // Closed = a later entry has a followup with that ref and a status other than not_applied.
  const closed = new Map();
  for (const e of entries) for (const f of e.followups ?? []) closed.set(f.ref, f.status);
  const rows = [];
  for (const e of scoped) {
    for (const p of e.proposals ?? []) {
      const status = closed.get(ref(e, p));
      if (status && status !== "not_applied") continue;
      const ch = p.target ? gitChanges(p.target, e.date) : { commits: [], uncommitted: false };
      rows.push({
        ref: ref(e, p), target: p.target ?? "—", summary: p.summary ?? "", metric: p.metric ?? "—",
        last_status: status ?? "open", changed_since: ch.commits.length > 0 || ch.uncommitted,
        commits: ch.commits, uncommitted: ch.uncommitted,
      });
    }
  }
  print(rows, (rs) => rs.length
    ? table(["Ref", "Target", "Proposal", "Metric to watch", "Status", "Target changed since?"],
        rs.map((r) => [r.ref, `\`${r.target}\``, r.summary, r.metric, r.last_status,
          r.changed_since ? `yes${r.commits.length ? ` (${r.commits.join("; ")})` : ""}${r.uncommitted ? " + uncommitted" : ""}` : "no"]))
    : "No open proposals.");
}

if (cmd === "scorecards") {
  const by = new Map();
  for (const e of scoped) for (const a of e.agents ?? []) by.set(a.type, [...(by.get(a.type) ?? []), a]);
  const nums = (xs, k) => xs.map((x) => x[k]).filter((v) => typeof v === "number");
  const rows = [...by].map(([type, xs]) => ({
    type, runs: xs.length,
    avg_tokens: avg(nums(xs, "tokens")), avg_cost_usd: avg(nums(xs, "cost_usd")),
    avg_duration_min: avg(nums(xs, "duration_min")), avg_tool_uses: avg(nums(xs, "tool_uses")),
    avg_spawn_overhead: avg(nums(xs, "spawn_overhead")),
    rework_share: xs.filter((x) => x.rework).length / xs.length,
    blocked_share: xs.filter((x) => ["blocked", "failed", "questions"].includes(x.result)).length / xs.length,
    hook_denials: nums(xs, "hook_denials").reduce((a, b) => a + b, 0),
  })).sort((a, b) => (b.avg_tokens ?? 0) - (a.avg_tokens ?? 0));
  print(rows, (rs) => rs.length
    ? table(["Agent", "Runs", "Avg tokens", "Avg $", "Avg min", "Avg tools", "Avg spawn overhead", "Rework", "Blocked/asked", "Hook denials"],
        rs.map((r) => [r.type, r.runs, r.avg_tokens === null ? "—" : Math.round(r.avg_tokens).toLocaleString("en-US"),
          r.avg_cost_usd === null ? "—" : `$${r.avg_cost_usd.toFixed(2)}`, r1(r.avg_duration_min), r1(r.avg_tool_uses),
          r.avg_spawn_overhead === null ? "—" : Math.round(r.avg_spawn_overhead).toLocaleString("en-US"),
          `${Math.round(100 * r.rework_share)}%`, `${Math.round(100 * r.blocked_share)}%`, r.hook_denials]))
    : "No agent data in the ledger yet.");
}

if (cmd === "reviewers") {
  const by = new Map();
  for (const e of scoped) for (const r of e.reviewers ?? []) {
    const cur = by.get(r.reviewer) ?? { accepted: 0, rejected: 0, deferred: 0, runs: 0 };
    cur.accepted += r.accepted ?? 0;
    cur.rejected += r.rejected ?? 0;
    cur.deferred += r.deferred ?? 0;
    cur.runs++;
    by.set(r.reviewer, cur);
  }
  const rows = [...by].map(([reviewer, c]) => ({
    reviewer, ...c, precision: c.accepted + c.rejected ? c.accepted / (c.accepted + c.rejected) : null,
  }));
  print(rows, (rs) => rs.length
    ? table(["Reviewer", "Runs", "Accepted", "Rejected", "Deferred", "Precision"],
        rs.map((r) => [r.reviewer, r.runs, r.accepted, r.rejected, r.deferred,
          r.precision === null ? "—" : `${Math.round(100 * r.precision)}%`]))
    : "No reviewer data in the ledger yet.");
}

if (cmd === "trend") {
  const rows = scoped.map((e) => ({
    date: e.date, workflow: e.workflow, slug: e.slug, mode: e.mode, ...(e.totals ?? {}), scores: e.scores ?? {},
  }));
  print(rows, (rs) => rs.length
    ? table(["Date", "Workflow", "Slug", "Agents", "Tokens", "Cost", "Wall min", "Agents min", "User wait min", "Scores"],
        rs.map((r) => [r.date, r.workflow, r.slug, r.agents ?? "—",
          typeof r.tokens === "number" ? r.tokens.toLocaleString("en-US") : "—",
          typeof r.cost_usd === "number" ? `$${r.cost_usd.toFixed(2)}` : "—",
          r.wall_min ?? "—", r.agents_min ?? "—", r.user_wait_min ?? "—",
          Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(" · ") || "—"]))
    : "No entries for this scope yet.");
}
