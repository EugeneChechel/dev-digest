// Shared by plan-slice.mjs and ac-coverage.mjs: which specs a plan names, the criteria in a spec,
// and the criteria a text refers to ("S23 AC-5…AC-7, NFR-1; S24 AC-2").
import { readFileSync } from "node:fs";

/** Split markdown into sections of one heading level; a higher-level heading also ends a section. */
export function sections(md, level) {
  const own = new RegExp(`^#{${level}} `);
  const end = new RegExp(`^#{1,${level}} `);
  const found = [];
  let open = null;
  let fenced = false;
  for (const line of md.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && end.test(line)) {
      open = null;
      if (own.test(line)) found.push((open = { heading: line, lines: [] }));
    }
    open?.lines.push(line);
  }
  return found.map((s) => ({ heading: s.heading, text: s.lines.join("\n") }));
}

/** A spec with its numbered items: "AC-1" → its full line. */
export function readSpec(path) {
  const text = readFileSync(path, "utf8");
  const items = new Map();
  let open = null;
  for (const line of text.split("\n")) {
    const m = /^- (?:\[.\] )?((?:AC|NFR|EC|NG)-\d+)\b/.exec(line);
    if (m) items.set((open = m[1]), line);
    else if (open && /^\s+\S/.test(line)) items.set(open, `${items.get(open)}\n${line}`);
    else open = null;
  }
  return { path, text, id: /^Spec ID: (SPEC-\d+)/m.exec(text)?.[1] ?? path, items };
}

export function planSpecs(plan) {
  const header = plan.split("\n").find((l) => l.startsWith("Статус:")) ?? "";
  return [...new Set(header.match(/specs\/[\w-]+\/M\d+-[a-z0-9-]+\.md/g) ?? [])].map(readSpec);
}

/**
 * Criteria named in a text, per spec id. "S23" or "SPEC-23" applies until the next one on the
 * same line; without one, `fallback` (a plan's only spec) is used, or else the ref is skipped.
 */
export function refsIn(text, specs, fallback = specs.length === 1 ? specs[0].id : undefined) {
  const byId = new Map(specs.map((s) => [s.id, new Set()]));
  const token = /\b(?:SPEC-|S)(\d+)\b|\b(AC|NFR|EC|NG)-(\d+)(?:\s*(?:…|\.\.\.?|–)\s*(?:\2-)?(\d+))?/g;
  for (const line of text.split("\n")) {
    let spec = fallback;
    for (const m of line.matchAll(token)) {
      if (m[1]) spec = `SPEC-${m[1]}`;
      else for (let n = Number(m[3]); n <= Number(m[4] ?? m[3]); n++) byId.get(spec)?.add(`${m[2]}-${n}`);
    }
  }
  return byId;
}
