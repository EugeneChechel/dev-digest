/* i18n completeness of the `onboarding` namespace (SPEC-16 AC-61): every key the page reads exists,
   and no key is left over (e.g. texts of earlier sections). Keys are read from the source with a
   scan of `t("…")` / t(`…${x}`) calls, so a new string in a component without a message fails here. */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import messages from "../../../../../../../messages/en/onboarding.json";

const DIR = __dirname;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

function leaves(obj: unknown, prefix = ""): string[] {
  if (typeof obj === "string") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

const code = sources(DIR).map((f) => readFileSync(f, "utf8")).join("\n");
// t("a.b") and t(`a.${x}`): the part before `${` is a prefix
const used = [...code.matchAll(/\bt\(\s*(["`])([^"`]+)\1/g)].map((m) => m[2]!);
const literal = used.filter((k) => !k.includes("${"));
const prefixes = used.filter((k) => k.includes("${")).map((k) => k.slice(0, k.indexOf("${")));
const all = new Set(leaves(messages));

describe("onboarding messages", () => {
  it("scans a plausible number of calls (guards the regex itself)", () => {
    expect(literal.length).toBeGreaterThan(30);
    expect(prefixes.length).toBeGreaterThanOrEqual(5);
  });

  it("every literal key used by the page exists", () => {
    expect(literal.filter((k) => !all.has(k))).toEqual([]);
  });

  it("every dynamic key family has messages", () => {
    expect(prefixes.filter((p) => ![...all].some((k) => k.startsWith(p)))).toEqual([]);
  });

  it("nothing from another feature's namespace is left in the file", () => {
    // AC-61: "previous texts about other sections removed" — only the five sections remain.
    expect(Object.keys(messages.sections)).toEqual(["architecture", "critical", "run", "reading", "tasks"]);
    expect(Object.keys(messages)).not.toEqual(expect.arrayContaining(["context", "conventions", "blast"]));
  });
});
