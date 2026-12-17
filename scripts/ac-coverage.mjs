#!/usr/bin/env node
// Which acceptance criteria of a spec have a test that names them.
//   node scripts/ac-coverage.mjs <spec.md> <test file or folder> [...]
// A test covers a criterion when a test title contains its ID: it("AC-7 adds a commit…").
// Prints a table; exit 1 if a criterion without "manual" as its only check has no test.
// It proves that a test exists, not that the test is good: that stays with the reviewer.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const [spec, ...paths] = process.argv.slice(2);
if (!spec || paths.length === 0) {
  console.error("usage: scripts/ac-coverage.mjs <spec.md> <test file or folder> [...]");
  process.exit(2);
}
const walk = (p) =>
  statSync(p).isDirectory()
    ? readdirSync(p).filter((n) => n !== "node_modules").flatMap((n) => walk(join(p, n)))
    : /\.(test\.tsx?|flow\.json)$/.test(p) ? [p] : [];

const hits = new Map();
for (const file of new Set(paths.flatMap(walk))) {
  const text = readFileSync(file, "utf8");
  const titles = file.endsWith(".json")
    ? [text]
    : [...text.matchAll(/\b(?:it|test|describe)(?:\.\w+)*(?:\([^"'`]*\))?\(\s*(["'`])([\s\S]*?)\1/g)].map((t) => t[2]);
  for (const title of titles) {
    for (const [id] of title.matchAll(/\b(?:AC|NFR|EC)-\d+\b/g)) {
      if (!hits.has(id)) hits.set(id, new Set());
      hits.get(id).add(file);
    }
  }
}

let missing = 0;
for (const line of readFileSync(spec, "utf8").split("\n")) {
  const id = /^- (?:\[.\] )?((?:AC|NFR)-\d+) /.exec(line)?.[1];
  if (!id) continue;
  const manual = /\(verify: manual\)/.test(line);
  const files = [...(hits.get(id) ?? [])];
  if (files.length === 0 && !manual) missing += 1;
  console.log(`${files.length ? "✓" : manual ? "–" : "✗"} ${id}  ${files.join(", ") || (manual ? "manual" : "no test")}`);
}
console.log(missing ? `\n${missing} without a test` : "\nall covered");
process.exit(missing ? 1 : 0);
