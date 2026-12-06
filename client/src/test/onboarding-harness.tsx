/* Test harness for the Onboarding Tour page: providers (real RepoProvider, TanStack Query,
   next-intl with every namespace the tree reads) and fixtures that follow the `Onboarding`
   contract. The fetch boundary is mocked with `mockApi` from blast-harness. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Onboarding, OnboardingResponse } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import onboarding from "../../messages/en/onboarding.json";
import shell from "../../messages/en/shell.json";
import common from "../../messages/en/common.json";

export { mockApi } from "./blast-harness";

export const REPO = {
  id: "r1",
  workspace_id: "w1",
  owner: "acme",
  name: "payments-api",
  full_name: "acme/payments-api",
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
};

export function renderTour(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" now={new Date()} timeZone="UTC" messages={{ onboarding, shell, common }}>
        <RepoProvider>{ui}</RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function tourFixture(over: Partial<Onboarding["metadata"]> = {}, parts: Partial<Onboarding> = {}): Onboarding {
  return {
    architecture_overview: {
      narrative: "The **core** is small. <script>alert(1)</script>",
      facts: {
        languages: [{ language: "TypeScript", files: 5 }],
        package_manager: "pnpm",
        top_level_dirs: ["src"],
        entry_points: ["src/main.ts"],
      },
      diagram: 'flowchart LR\n  d0["src"]',
      components: [
        { name: "src", kind: "directory" },
        { name: "db", kind: "service" },
      ],
      connections: [{ from: "src", to: "db" }],
    },
    critical_paths: [
      {
        path: "src/api.ts",
        kind: "endpoint",
        reason: { endpoints: 3, crons: 0, imports: 1, imported_by: 12 },
        note: "Serves the public API",
      },
    ],
    how_to_run: [
      { step: "install", command: "pnpm install", source: "pnpm-lock.yaml" },
      { step: "run", command: "pnpm run dev", source: "package.json" },
    ],
    guided_reading: [
      { position: 1, path: "src/a.ts", reason: { rank_position: 1, imported_by: 12 }, why: null },
      { position: 2, path: "src/b.ts", reason: { rank_position: 2, imported_by: 4 }, why: "Wires the db" },
    ],
    first_tasks: [{ title: "Add a test", scope: "src/a.ts", difficulty: "Low", description: "Cover a." }],
    metadata: {
      status: "full",
      reasons: [],
      generated_at: new Date(Date.now() - 3600_000).toISOString(),
      indexed_sha: "abc1234def5678",
      generator_version: 1,
      files_indexed: 5,
      files_total: 9,
      rank_signal: "import_graph",
      truncated: false,
      provider: "openrouter",
      model: "deepseek/deepseek-v4-flash",
      llm_calls: 1,
      tokens_in: 10,
      tokens_out: 5,
      cost_usd: 0.002,
      ...over,
    },
    ...parts,
  };
}

export function responseFixture(over: Partial<OnboardingResponse> = {}): OnboardingResponse {
  return {
    tour: null,
    stale: false,
    stale_reasons: [],
    index_sha: "abc1234def5678",
    generation: { state: "idle", started_at: null, reasons: [] },
    ...over,
  };
}
