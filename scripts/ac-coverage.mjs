#!/usr/bin/env node
// Which acceptance criteria are named by a test, per spec of a plan.
//
//   node scripts/ac-coverage.mjs <plan.md | spec.md> [--missing]
//
// A test names a criterion as "S23 AC-5" / "SPEC-23 AC-5", or as plain "AC-5" in a file that
// mentions exactly one spec. The table proves only that a test names the criterion, not that it
// checks it. Always exits 0 when the input is readable: criteria may have other evidence.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { planSpecs, readSpec, refsIn } from "./lib/spec-refs.mjs";

const input = process.argv[2];
if (!input || input.startsWith("--")) {
  console.error("usage: node scripts/ac-coverage.mjs <plan.md | spec.md> [--missing]");
  process.exit(2);
}
const onlyMissing = process.argv.includes("--missing");
const specs = /(^|\/)specs\//.test(input) ? [readSpec(input)] : planSpecs(readFileSync(input, "utf8"));
if (!specs.length) { console.error("✗ the plan header names no spec"); process.exit(1); }

const tests = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 })
  .split("\0")
  .filter((f) => /\.test\.tsx?$|\.flow\.json$/.test(f));

const found = new Map(specs.map((s) => [s.id, new Map()]));
for (const file of tests) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { continue; } // deleted in the working tree
  const named = new Set([...text.matchAll(/\b(?:SPEC-|S)(\d+)\b(?=[^\n]*\bAC-)|\bSPEC-(\d+)\b/g)].map((m) => `SPEC-${m[1] ?? m[2]}`));
  const only = named.size === 1 ? [...named][0] : undefined;
  text.split("\n").forEach((line, i) => {
    for (const [id, refs] of refsIn(line, specs, only)) for (const ac of refs) {
      const at = found.get(id);
      if (!at.has(ac)) at.set(ac, []);
      at.get(ac).push(`${file}:${i + 1}`);
    }
  });
}

for (const spec of specs) {
  const acs = [...spec.items.keys()].filter((id) => id.startsWith("AC-"));
  const at = found.get(spec.id);
  const covered = acs.filter((ac) => at.has(ac));
  console.log(`## ${spec.id}: ${covered.length} of ${acs.length} AC named by a test`);
  if (!onlyMissing) for (const ac of covered) {
    const places = at.get(ac);
    console.log(`- ${ac}: ${places.slice(0, 3).join(", ")}${places.length > 3 ? ` (+${places.length - 3})` : ""}`);
  }
  console.log(`- No test names: ${acs.filter((ac) => !at.has(ac)).join(", ") || "—"}\n`);
}
