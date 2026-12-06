/* Pure helpers of the Onboarding Tour page (SPEC-16 AC-11, AC-12, AC-23, AC-32, AC-52, AC-63). */
import { describe, it, expect } from "vitest";
import type { Settings } from "@devdigest/shared";
import { truncateMiddle } from "@/lib/format";
import { firstRecoveryAction, indexWarning, onboardingModelLabel, tourToMarkdown } from "./helpers";
import { tourFixture } from "@/test/onboarding-harness";
import onboarding from "../../../../../../../messages/en/onboarding.json";

describe("helpers", () => {
  it("firstRecoveryAction picks the first reason of the Reference table that has an action (AC-23)", () => {
    expect(firstRecoveryAction(["index_bounded", "model_failed", "no_index"])).toBe("resync");
    expect(firstRecoveryAction(["model_failed", "no_api_key"])).toBe("addKey");
    expect(firstRecoveryAction(["index_bounded", "flag_off", "unsupported_language"])).toBeNull();
  });

  it("indexWarning: missing/non-full warns, partial+no_files is the unsupported-language case, full is silent (AC-12, AC-63)", () => {
    expect(indexWarning(undefined)).toEqual({ kind: "warn", status: "missing" });
    expect(indexWarning({ status: "degraded" })).toEqual({ kind: "warn", status: "degraded" });
    expect(indexWarning({ status: "partial", reason: "no_files" })).toEqual({ kind: "unsupportedLanguage" });
    expect(indexWarning({ status: "partial", reason: "bounded" })).toEqual({ kind: "warn", status: "partial" });
    expect(indexWarning({ status: "full" })).toEqual({ kind: "none" });
  });

  it("onboardingModelLabel: workspace override, else the registry default (AC-11)", () => {
    const s = (m?: string) =>
      ({ feature_models: m ? { onboarding: { provider: "openrouter", model: m } } : {} }) as unknown as Settings;
    expect(onboardingModelLabel(s("x/y"))).toBe("x/y");
    expect(onboardingModelLabel(s())).toBe("deepseek/deepseek-v4-flash");
    expect(onboardingModelLabel(undefined)).toBe("deepseek/deepseek-v4-flash");
  });

  it("truncateMiddle keeps both ends and short paths intact (AC-52)", () => {
    const long = "src/modules/payments/webhooks/handlers/stripe-invoice-paid.handler.ts";
    const out = truncateMiddle(long, 30);
    expect(out).toHaveLength(30);
    expect(out.startsWith("src/modules")).toBe(true);
    expect(out.endsWith("handler.ts")).toBe(true);
    expect(truncateMiddle("src/a.ts", 30)).toBe("src/a.ts");
  });

  it("tourToMarkdown follows the export format: title, five sections, mermaid block, sh blocks (AC-32)", () => {
    const flat = (obj: Record<string, unknown>, prefix = ""): Record<string, string> =>
      Object.entries(obj).reduce(
        (acc, [k, v]) => {
          const key = prefix ? `${prefix}.${k}` : k;
          return typeof v === "object" && v
            ? { ...acc, ...flat(v as Record<string, unknown>, key) }
            : { ...acc, [key]: String(v) };
        },
        {} as Record<string, string>,
      );
    const dict = flat(onboarding);
    const t = (key: string, v: Record<string, string | number> = {}) =>
      (dict[key] ?? key).replace(/\{(\w+)[^}]*\}/g, (_m, n) => String(v[n] ?? ""));
    const md = tourToMarkdown(tourFixture(), "acme/payments-api", t);
    expect(md.startsWith("# Onboarding for acme/payments-api")).toBe(true);
    const headings = md.split("\n").filter((l) => l.startsWith("## "));
    expect(headings).toEqual([
      "## Architecture overview",
      "## Critical paths",
      "## How to run locally",
      "## Guided reading path",
      "## First tasks",
    ]);
    expect(md).toContain("```mermaid");
    expect(md).toContain("```sh\n   pnpm install\n   ```");
    expect(md).toContain("1. `src/api.ts` — Serves the public API");
    expect(md).toContain("**Add a test** (Low) — src/a.ts: Cover a.");
  });
});
