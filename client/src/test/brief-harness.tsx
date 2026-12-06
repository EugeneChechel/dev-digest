/* Test harness for the PR Brief block (M5): a QueryClient without retries, an intl provider
   with every namespace the tree reads (brief, common) plus `now`/`timeZone` for relative time,
   and a PrBriefRecord fixture. Reuses the routed fetch mock of the blast harness. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefRecord } from "@devdigest/shared";
import brief from "../../messages/en/brief.json";
import common from "../../messages/en/common.json";

export { mockApi } from "./blast-harness";

export function renderBrief(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" now={new Date("2026-12-06T12:00:00Z")} timeZone="UTC" messages={{ brief, common }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

type MetaOver = Partial<PrBriefRecord["metadata"]>;

export function briefFixture(over: Partial<Omit<PrBriefRecord, "metadata">> & { metadata?: MetaOver } = {}): PrBriefRecord {
  const { metadata, ...rest } = over;
  return {
    summary: "Adds rate limiting to public endpoints.",
    risks: [
      {
        kind: "security",
        title: "Hardcoded Stripe key",
        explanation: "A live key is committed in config.",
        severity: "high",
        file_refs: ["src/config.ts", "src/other.ts"],
      },
    ],
    review_focus: [
      { file: "src/config.ts", line: 12, reason: "secret literal" },
      { file: "src/middleware/ratelimit.ts", line: 3, reason: "window logic" },
    ],
    inputs: [],
    metadata: {
      head_sha: "abc123",
      generated_at: "2026-12-06T11:00:00Z",
      generator_version: 1,
      provider: "anthropic",
      model: "claude-test",
      llm_calls: 1,
      input_tokens: 100,
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.0123,
      truncated: false,
      dropped: { risks: 0, review_focus: 0 },
      stale: false,
      stale_reasons: [],
      ...metadata,
    },
    ...rest,
  };
}

/** Reply of the API error envelope `{ error: { code, message, details } }`. */
export const apiError = (code: string, message = "boom", status = 400, details?: unknown) => ({
  status,
  body: { error: { code, message, details } },
});
