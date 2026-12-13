/* Test harness for the Eval Pipeline UI: the routed fetch mock of blast-harness (the boundary),
   a QueryClient without retries and an intl provider with every namespace the tree reads
   (eval, common, agents). Fixtures follow the EvalRunSummary / EvalCase / EvalCompare contracts. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCase, EvalCompare, EvalRunConfig, EvalRunSummary } from "@devdigest/shared";
import evalMessages from "../../messages/en/eval.json";
import common from "../../messages/en/common.json";
import agents from "../../messages/en/agents.json";
import shell from "../../messages/en/shell.json";

export { mockApi, type Routes } from "./blast-harness";

export const NOW = new Date("2026-01-15T10:00:00Z");

export function renderEval(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="en"
        now={NOW}
        timeZone="UTC"
        messages={{ eval: evalMessages, common, agents, shell } as never}
      >
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function runSummary(over: Partial<EvalRunSummary> = {}): EvalRunSummary {
  return {
    id: "run-1",
    agent_id: "agent-1",
    agent_name: "Reviewer",
    status: "done",
    error: null,
    created_at: "2026-01-15T09:00:00.000Z",
    finished_at: "2026-01-15T09:01:00.000Z",
    agent_version: 2,
    provider: "openai",
    model: "gpt-4.1",
    dataset_version: 3,
    snapshot_hash: "h1",
    case_count: 4,
    cases_finished: 4,
    cases_passed: 3,
    cases_errored: 0,
    recall: 0.75,
    precision: 1,
    citation_pass_rate: 1,
    invalid_citations: 0,
    unlabelled: 0,
    cost_usd: 0.05,
    duration_ms: 1000,
    ...over,
  } as EvalRunSummary;
}

export function evalCase(over: Partial<EvalCase> = {}): EvalCase {
  return {
    id: "case-1",
    agent_id: "agent-1",
    source_finding_id: "finding-1",
    name: "off-by-one",
    notes: null,
    scope: "file",
    expectations: [{ kind: "must_find", file: "src/a.ts", start_line: 2, end_line: 2 }],
    input_diff: "diff --git a/src/a.ts b/src/a.ts\n+const b = 2;\n",
    input_bytes: 50,
    pr_title: "Add b",
    pr_body: null,
    head_sha: "sha-1",
    created_at: "2026-01-15T09:00:00.000Z",
    updated_at: "2026-01-15T09:00:00.000Z",
    status: "never_run",
    latest: null,
    ...over,
  } as EvalCase;
}

export function runConfig(over: Partial<EvalRunConfig> = {}): EvalRunConfig {
  return {
    agent_version: 1,
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "Be strict.\nCheck bounds.",
    strategy: "single-pass",
    skills: [],
    ...over,
  };
}

export function compareFixture(over: Partial<EvalCompare> = {}): EvalCompare {
  return {
    base: runSummary({ id: "run-1", agent_version: 1, recall: 0.5, dataset_version: 3 }),
    head: runSummary({ id: "run-2", agent_version: 2, recall: 0.75, dataset_version: 3 }),
    base_config: runConfig(),
    head_config: runConfig({ agent_version: 2, system_prompt: "Be strict.\nCheck bounds.\nCheck nulls." }),
    same_dataset: true,
    deltas: {
      recall: 0.25,
      precision: 0,
      citation_pass_rate: 0,
      invalid_citations: 0,
      cases_passed: 1,
      cost_usd: 0.01,
    },
    cases: [
      { case_id: "a", name: "case-fixed", label: "fixed" },
      { case_id: "b", name: "case-regressed", label: "regressed" },
      { case_id: "c", name: "case-same", label: "unchanged_pass" },
    ],
    ...over,
  } as EvalCompare;
}
