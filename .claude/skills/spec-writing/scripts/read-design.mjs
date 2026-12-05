#!/usr/bin/env node
// Read the bundled design `DevDigest Design (standalone).html` (screens are gzip+base64
// JSX files in a JSON manifest, so grep on the HTML finds nothing). Read-only. Run from the repo root.
//
//   node .claude/skills/spec-writing/scripts/read-design.mjs list                 # source files + their header line
//   node .claude/skills/spec-writing/scripts/read-design.mjs labels               # artboards on the design canvas
//   node .claude/skills/spec-writing/scripts/read-design.mjs show blast.jsx       # one file, numbered lines
//   node .claude/skills/spec-writing/scripts/read-design.mjs show blast.jsx --lines 1-80
//   node .claude/skills/spec-writing/scripts/read-design.mjs grep Resync          # search every source file
//   add --file <path.html> to read another bundle
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const file = opt("--file") || "DevDigest Design (standalone).html";
const range = opt("--lines");
const [cmd, arg] = args;

if (!existsSync(file)) { console.error(`read-design: ${file} not found (run from the repo root or pass --file).`); process.exit(2); }
const html = readFileSync(file, "utf8");
const block = (type) => {
  const m = html.match(new RegExp(`<script type="__bundler/${type}">\\s*([\\s\\S]*?)\\s*</script>`));
  if (!m) { console.error(`read-design: no __bundler/${type} block in ${file}.`); process.exit(2); }
  return JSON.parse(m[1]);
};

const sources = () => {
  const manifest = block("manifest");
  return Object.entries(manifest)
    .filter(([, v]) => /jsx|javascript/.test(v.mime) && v.mime !== "text/javascript") // text/javascript = vendored React/Babel
    .map(([key, v]) => {
      const buf = Buffer.from(v.data, "base64");
      const text = (v.compressed ? gunzipSync(buf) : buf).toString("utf8");
      const top = text.split("\n").filter((l) => l.trim()).slice(0, 5);
      const named = top.find((l) => /[\w-]+\.jsx/.test(l)) || top[0] || "";
      const head = named;
      const name = (named.match(/([\w-]+\.jsx)/) || [])[1] || key;
      return { key, name, head: head.trim(), text };
    });
};
const pick = (q) => {
  const all = sources();
  const hit = all.filter((s) => s.name === q || s.key === q);
  if (hit.length !== 1) {
    console.error(`read-design: "${q}" matches ${hit.length} file(s). Use a name from \`list\`.`);
    process.exit(2);
  }
  return hit[0];
};

switch (cmd) {
  case "list":
    for (const s of sources()) console.log(`${s.name.padEnd(28)} ${s.head.replace(/^\/\*\s*|\s*\*\/$/g, "").slice(0, 140)}`);
    break;
  case "labels": {
    const tpl = block("template");
    for (const m of String(tpl).matchAll(/label="([^"]*)"/g)) console.log(m[1]);
    break;
  }
  case "show": {
    if (!arg) { console.error("read-design: show <name.jsx>"); process.exit(2); }
    const lines = pick(arg).text.split("\n");
    const [a, b] = (range || `1-${lines.length}`).split("-").map(Number);
    for (let i = Math.max(1, a); i <= Math.min(lines.length, b || a); i++) console.log(`${String(i).padStart(5)}  ${lines[i - 1]}`);
    break;
  }
  case "grep": {
    if (!arg) { console.error("read-design: grep <text>"); process.exit(2); }
    const needle = arg.toLowerCase();
    for (const s of sources()) s.text.split("\n").forEach((l, i) => {
      if (l.toLowerCase().includes(needle)) console.log(`${s.name}:${i + 1}: ${l.trim().slice(0, 200)}`);
    });
    break;
  }
  default:
    console.error("usage: read-design.mjs list | labels | show <name.jsx> [--lines A-B] | grep <text> [--file <bundle.html>]");
    process.exit(2);
}
