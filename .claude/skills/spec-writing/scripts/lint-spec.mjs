#!/usr/bin/env node
// Lint DevDigest feature specs (specs/<module>/M<N>-<feature>.md) against specs/README.md.
// Read-only: it never writes. Run from the repo root.
//
//   node .claude/skills/spec-writing/scripts/lint-spec.mjs                 # every spec + index
//   node .claude/skills/spec-writing/scripts/lint-spec.mjs specs/server/M5-x.md
//   node .claude/skills/spec-writing/scripts/lint-spec.mjs --strict ...    # new-spec rules (impl-detail, verify, trace, NFR coverage) become errors
//   node .claude/skills/spec-writing/scripts/lint-spec.mjs --next-id       # print the next free SPEC-NN
//
// Exit 1 if any ERROR. Output: <file>:<line> ERROR|WARN <code> <message>.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, normalize, relative, basename } from "node:path";

const MODULES = ["server", "client", "reviewer-core", "e2e", "mcp"];
const SECTIONS = [
  "Problem and user", "Goals / Non-goals", "User stories", "Acceptance criteria (EARS)",
  "Edge cases", "Non-functional requirements", "Inputs and provenance", "Untrusted inputs", "Open questions",
];
const STATUS = /^Status: (draft|approved|implemented|superseded by SPEC-\d{2,})$/;
const VERIFY = /\(verify: (unit|it|e2e|contract|manual)(, (unit|it|e2e|contract|manual))*\)\s*$/;
const NFR_CATS = ["performance", "cost", "security", "compatibility", "observability", "a11y", "i18n", "testing", "rate-limit", "usability"];
const NFR_CORE = ["performance", "cost", "security", "compatibility", "observability", "testing"];
const NFR_UI = ["a11y", "i18n"];
const MERMAID_TYPES = /^(flowchart|graph|sequenceDiagram|stateDiagram-v2|stateDiagram|erDiagram|classDiagram|journey|timeline)\b/;
const VAGUE = /\b(fast|quickly|user-friendly|intuitive|properly|appropriate(ly)?|as needed|easy|easily|etc\.?|and\/or|robust|seamless(ly)?|efficient(ly)?)\b/i;
// "How" leaking into a "what" document. Warnings by default, errors with --strict.
const IMPL = [
  [/\b(src|test)\/[\w./[\]-]+/, "code path"],
  [/\b[\w-]+\.(tsx?|mjs|cjs|jsx)\b/, "source file"],
  [/\bcontainer\.\w+/, "DI wiring"],
  [/\buse[A-Z]\w+\b/, "React hook"],
  [/\b(repository|routes\.ts|service\.ts|helpers\.ts|constants\.ts)\b/, "code unit"],
  [/\bmigration\b|\b\d{4}_\*/i, "DB migration"],
  [/\b(onion|query keys?|barrel)\b/i, "implementation structure"],
];

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const nextIdOnly = args.includes("--next-id");
const root = process.cwd();
const specsDir = join(root, "specs");
if (!existsSync(specsDir)) {
  console.error("lint-spec: run from the repo root (specs/ not found).");
  process.exit(2);
}

const allSpecs = MODULES.flatMap((m) => {
  const d = join(specsDir, m);
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => `specs/${m}/${f}`) : [];
});
const targets = args.filter((a) => !a.startsWith("--"));
const files = targets.length ? targets : allSpecs;

let errors = 0, warnings = 0;
const out = (file, line, level, code, msg) => {
  if (level === "ERROR") errors++; else warnings++;
  console.log(`${file}:${line} ${level} ${code} ${msg}`);
};
const soft = (file, line, code, msg) => out(file, line, strict ? "ERROR" : "WARN", code, msg); // new-spec rules

// ---------- global: ids ----------
const idOf = new Map(); // file -> SPEC-NN
for (const f of allSpecs) {
  const m = readFileSync(join(root, f), "utf8").match(/^Spec ID: (SPEC-\d{2,})$/m);
  if (m) idOf.set(f, m[1]);
}
const nums = [...idOf.values()].map((id) => Number(id.slice(5)));
const nextId = `SPEC-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, "0")}`;
if (nextIdOnly) {
  console.log(nextId);
  process.exit(0);
}
const byId = new Map();
for (const [f, id] of idOf) byId.set(id, [...(byId.get(id) || []), f]);
for (const [id, fs] of byId) if (fs.length > 1) out(fs[1], 2, "ERROR", "id-duplicate", `${id} is also used by ${fs[0]}`);

// ---------- per spec ----------
for (const file of files) {
  const abs = join(root, file);
  if (!existsSync(abs) || !statSync(abs).isFile()) { out(file, 0, "ERROR", "missing", "file not found"); continue; }
  const rel = relative(root, abs).split("\\").join("/");
  const text = readFileSync(abs, "utf8");
  const L = text.split("\n");
  const at = (re) => { const i = L.findIndex((l) => re.test(l)); return i < 0 ? 0 : i + 1; };

  const fm = rel.match(/^specs\/([a-z-]+)\/M(\d+)-[a-z0-9-]+\.md$/);
  if (!fm || !MODULES.includes(fm[1])) out(rel, 1, "ERROR", "path", "must be specs/<module>/M<N>-<kebab-feature>.md");

  // header
  if (!/^# Spec: .+/.test(L[0] || "")) out(rel, 1, "ERROR", "title", "line 1 must be `# Spec: <Feature name> (<module>)`");
  if (!/^Spec ID: SPEC-\d{2,}$/.test(L[1] || "")) out(rel, 2, "ERROR", "header", "line 2 must be `Spec ID: SPEC-NN`");
  if (!STATUS.test(L[2] || "")) out(rel, 3, "ERROR", "header", "line 3 must be `Status: draft|approved|implemented|superseded by SPEC-NN`");
  if (!/^Supersedes: .+/.test(L[3] || "")) out(rel, 4, "ERROR", "header", "line 4 must be `Supersedes: <SPEC-NN (path) | —>`");
  const ms = (L[4] || "").match(/^Milestone: M(\d+) · Related: .+ · Design: .+/);
  if (!ms) out(rel, 5, "ERROR", "header", "line 5 must be `Milestone: M<N> · Related: … · Design: …`");
  else if (fm && ms[1] !== fm[2]) out(rel, 5, "ERROR", "milestone", `Milestone M${ms[1]} does not match file name M${fm[2]}`);
  // optional line 6: Revision (set by the main session when an approved spec goes back to draft)
  if (L[5] && L[5].trim() && !/^Revision: R\d+ · \d{4}-\d{2}-\d{2} · .+/.test(L[5]))
    out(rel, 6, "ERROR", "header", "line 6 is empty or `Revision: R<n> · YYYY-MM-DD · <reason>`");

  // supersedes target exists
  const sup = (L[3] || "").match(/SPEC-\d{2,}/);
  if (sup && !byId.has(sup[0])) out(rel, 4, "ERROR", "supersedes", `${sup[0]} does not exist`);
  const supBy = (L[2] || "").match(/superseded by (SPEC-\d{2,})/);
  if (supBy && !byId.has(supBy[1])) out(rel, 3, "ERROR", "superseded-by", `${supBy[1]} does not exist`);

  // sections
  const secs = L.map((l, i) => [l, i + 1]).filter(([l]) => l.startsWith("## "));
  const names = secs.map(([l]) => l.slice(3).trim());
  if (names.join("|") !== SECTIONS.join("|")) {
    out(rel, secs[0]?.[1] || 1, "ERROR", "sections", `sections must be exactly, in order: ${SECTIONS.join(" · ")} (got: ${names.join(" · ")})`);
  }
  const sectionOf = (lineNo) => { let s = ""; for (const [l, n] of secs) if (n <= lineNo) s = l.slice(3).trim(); return s; };

  // relative links resolve
  L.forEach((l, i) => {
    for (const m of l.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      const t = m[1];
      if (/^(https?:|mailto:)/.test(t) || t.includes("<")) continue;
      if (!existsSync(normalize(join(dirname(abs), t)))) out(rel, i + 1, "ERROR", "link", `broken relative link ${t}`);
    }
  });

  // acceptance criteria
  const acs = [];
  L.forEach((l, i) => {
    const m = l.match(/^- \[[ x]\] AC-(\d+) (.*)$/);
    if (m) acs.push({ n: Number(m[1]), text: m[2], line: i + 1 });
    else if (/^\s*-\s*(\[[ x]\]\s*)?AC-\d+/.test(l) && sectionOf(i + 1) === "Acceptance criteria (EARS)")
      out(rel, i + 1, "ERROR", "ac-format", "AC line must be `- [ ] AC-n <EARS sentence>`");
  });
  if (!acs.length) out(rel, at(/^## Acceptance criteria/), "ERROR", "ac-none", "no acceptance criteria");
  acs.forEach((a, i) => {
    if (a.n !== i + 1) out(rel, a.line, "ERROR", "ac-numbering", `expected AC-${i + 1}, got AC-${a.n} (sequential, no gaps)`);
    const t = a.text;
    if (!/\bshall\b/.test(t)) out(rel, a.line, "ERROR", "ears-shall", `AC-${a.n} has no "shall"`);
    if (!/^(The |WHEN |WHILE |IF |WHERE )/.test(t)) {
      out(rel, a.line, "ERROR", "ears-trigger", `AC-${a.n} must start with The / WHEN / WHILE / IF / WHERE (uppercase trigger)`);
    } else if (/^IF /.test(t) && !/\bTHEN\b/.test(t)) {
      out(rel, a.line, "ERROR", "ears-if-then", `AC-${a.n}: an IF (unwanted behaviour) criterion needs THEN`);
    }
    if (/^(When|While|If|Where) /.test(t)) out(rel, a.line, "ERROR", "ears-trigger", `AC-${a.n}: write the trigger in capitals`);
    if (!VERIFY.test(t)) soft(rel, a.line, "verify", `AC-${a.n} has no verification hint: end with (verify: unit|it|e2e|contract|manual)`);
    const v = t.match(VAGUE);
    if (v) out(rel, a.line, "WARN", "vague", `AC-${a.n} uses "${v[0]}"; replace it with a number, state or exact text`);
    const positive = (t.match(/\bshall\b(?! (not|never)\b)/g) || []).length;
    if (positive > 1) out(rel, a.line, "WARN", "compound", `AC-${a.n} has ${positive} "shall": one behaviour per AC (a negative "shall not / never" is fine)`);
  });
  const maxAc = acs.length;

  // references: AC-n exists; US / EC trace to AC or NG
  L.forEach((l, i) => {
    for (const m of l.matchAll(/\bAC-(\d+)\b/g)) {
      if (Number(m[1]) > maxAc && !/SPEC-\d+ AC-\d+/.test(l)) out(rel, i + 1, "ERROR", "ac-dangling", `AC-${m[1]} does not exist`);
    }
    const sec = sectionOf(i + 1);
    if (sec === "User stories" && /^- US-\d+/.test(l) && !/AC-\d+/.test(l)) out(rel, i + 1, "ERROR", "trace", "user story must point to its AC (→ AC-n)");
    if (sec === "Edge cases" && /^- EC-\d+/.test(l) && !/(AC-\d+|NG-\d+)/.test(l)) out(rel, i + 1, "ERROR", "trace", "edge case must point to an AC or a non-goal (→ AC-n | NG-n)");
    if (sec === "User stories" && /^- US-\d+/.test(l) && !/^- US-\d+ As an? .+, I want .+, so that /.test(l))
      out(rel, i + 1, "WARN", "story-form", "use `As a <role>, I want <capability>, so that <outcome>.`");
  });

  // traceability: G -> US, AC <- US/EC/NFR/Untrusted
  const goals = new Set(), goalsUsed = new Set(), acUsed = new Set();
  L.forEach((l, i) => {
    const sec = sectionOf(i + 1);
    const g = l.match(/^- G-(\d+)\b/);
    if (g && sec === "Goals / Non-goals") goals.add(g[1]);
    if (sec === "User stories") for (const m of l.matchAll(/\bG-(\d+)\b/g)) goalsUsed.add(m[1]);
    if (sec !== "Acceptance criteria (EARS)") for (const m of l.matchAll(/\bAC-(\d+)\b/g)) acUsed.add(Number(m[1]));
  });
  for (const g of goals) if (!goalsUsed.has(g)) soft(rel, at(new RegExp(`^- G-${g}\\b`)), "trace-goal", `G-${g} is not served by any user story (add (G-${g} → AC-n) to a US)`);
  for (const a of acs) if (!acUsed.has(a.n) && !/^The /.test(a.text))
    soft(rel, a.line, "trace-orphan", `AC-${a.n} is not referenced by any US, EC, NFR or untrusted input`);

  // non-functional requirements
  const nfrStart = at(/^## Non-functional requirements/), nfrEnd = at(/^## Inputs and provenance/);
  const nfrLines = L.slice(nfrStart, nfrEnd ? nfrEnd - 1 : undefined).map((l, k) => [l, nfrStart + k + 1]).filter(([l]) => /^- NFR-\d+/.test(l));
  const cats = new Set();
  nfrLines.forEach(([l, n]) => {
    const m = l.match(/^- NFR-\d+ ([a-z0-9-]+) — (.+)$/);
    if (!m) { out(rel, n, "ERROR", "nfr-format", "NFR line must be `- NFR-n <category> — <requirement>`"); return; }
    if (!NFR_CATS.includes(m[1])) soft(rel, n, "nfr-category", `unknown NFR category "${m[1]}" (use ${NFR_CATS.join(" | ")}; architecture belongs to the plan)`);
    cats.add(m[1]);
    if (!/n\/a:/.test(m[2])) {
      if (!VERIFY.test(m[2])) soft(rel, n, "verify", `NFR line has no (verify: …) hint`);
      const v = m[2].match(VAGUE);
      if (v) out(rel, n, "WARN", "vague", `NFR uses "${v[0]}"; give a number`);
    }
  });
  const needed = [...NFR_CORE, ...(fm && fm[1] === "client" ? NFR_UI : [])];
  const missing = needed.filter((c) => !cats.has(c));
  if (missing.length) soft(rel, nfrStart, "nfr-coverage", `NFR must address ${missing.join(", ")} (a requirement, or \`- NFR-n <category> — n/a: <reason>\`)`);

  // mermaid blocks
  let inBlock = false, isMermaid = false, first = true;
  L.forEach((l, i) => {
    if (/^```/.test(l)) {
      if (!inBlock) { inBlock = true; isMermaid = /^```mermaid\s*$/.test(l); first = true; } else inBlock = false;
      return;
    }
    if (inBlock && isMermaid && first && l.trim()) {
      first = false;
      if (!MERMAID_TYPES.test(l.trim())) out(rel, i + 1, "ERROR", "mermaid", `unknown diagram type "${l.trim()}"`);
    }
    if (inBlock && isMermaid && /\t/.test(l)) out(rel, i + 1, "WARN", "mermaid", "tab in a Mermaid block; use spaces");
  });
  if (inBlock) out(rel, L.length, "ERROR", "fence", "unclosed ``` block");

  // implementation details (outside code fences, Reference tables and Open questions)
  let fence = false, inRef = false;
  L.forEach((l, i) => {
    if (/^```/.test(l)) { fence = !fence; return; }
    if (/^### Reference/.test(l)) inRef = true; else if (/^##? /.test(l)) inRef = false;
    if (fence || inRef || i < 5 || sectionOf(i + 1) === "Open questions") return;
    for (const [re, what] of IMPL) {
      const m = l.match(re);
      if (m) { out(rel, i + 1, strict ? "ERROR" : "WARN", "impl-detail", `${what} "${m[0]}": a spec says what, the plan says how`); break; }
    }
  });
}

// ---------- index ----------
if (!targets.length) {
  const idxPath = join(specsDir, "README.md");
  const idx = existsSync(idxPath) ? readFileSync(idxPath, "utf8") : "";
  const lines = idx.split("\n");
  for (const f of allSpecs) {
    const linkTarget = f.slice("specs/".length);
    const hits = lines.map((l, i) => [l, i + 1]).filter(([l]) => l.includes(`](${linkTarget})`));
    if (hits.length !== 1) { out("specs/README.md", 0, "ERROR", "index", `${f} must be listed exactly once (found ${hits.length})`); continue; }
    const [l, n] = hits[0];
    const id = idOf.get(f);
    if (id && !l.includes(id)) out("specs/README.md", n, "ERROR", "index", `line for ${f} must carry ${id}`);
    const mod = f.split("/")[1];
    let head = "";
    for (let k = n - 1; k >= 0; k--) if (lines[k].startsWith("### ")) { head = lines[k].slice(4).trim(); break; }
    if (head !== mod) out("specs/README.md", n, "ERROR", "index", `${basename(f)} is listed under "### ${head}", expected "### ${mod}"`);
  }
}

console.log(`lint-spec: ${files.length} spec(s), ${errors} error(s), ${warnings} warning(s). Next free id: ${nextId}.`);
process.exit(errors ? 1 : 0);
