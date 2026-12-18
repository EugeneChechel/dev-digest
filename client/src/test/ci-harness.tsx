/* Test harness for Export to CI (M6): the routed fetch mock of blast-harness (the boundary), a
   QueryClient without retries, and an intl provider with every namespace the tree reads (ci, common,
   agents, shell). Fixtures follow the CiRun / CiInstallation / CiPreview contracts. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, CiInstallation, CiRun } from "@devdigest/shared";
import ci from "../../messages/en/ci.json";
import common from "../../messages/en/common.json";
import agents from "../../messages/en/agents.json";
import shell from "../../messages/en/shell.json";

export { mockApi, type Routes } from "./blast-harness";

export function renderCi(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" now={new Date("2026-01-15T10:00:00Z")} timeZone="UTC" messages={{ ci, common, agents, shell } as never}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function agentFixture(over: Partial<Agent> = {}): Agent {
  return {
    id: "ag1",
    name: "Security Reviewer",
    description: "",
    provider: "openrouter",
    model: "anthropic/claude-sonnet",
    system_prompt: "review",
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    ...over,
  } as Agent;
}

export function runFixture(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "run-1",
    repo: "acme/api",
    pr_number: 7,
    agent_id: "ag1",
    agent: "Security Reviewer",
    status: "succeeded",
    error: null,
    verdict: "comment",
    findings_count: 3,
    cost_usd: 0.0123,
    duration_ms: 12_500,
    ran_at: "2026-01-15T09:00:00.000Z",
    github_url: "https://github.com/acme/api/actions/runs/1",
    head_sha: "0123456789abcdef0123456789abcdef01234567",
    ...over,
  };
}

export function installationFixture(over: Partial<CiInstallation> = {}): CiInstallation {
  return {
    id: "inst-1",
    agent_id: "ag1",
    repo: "acme/api",
    target_type: "gha",
    workflow_version: 2,
    installed_at: "2026-01-15T08:00:00.000Z",
    last_run_status: null,
    last_run_at: null,
    ...over,
  };
}

export const REPOS = [
  { id: "r1", full_name: "acme/api", owner: "acme", name: "api" },
  { id: "r2", full_name: "acme/web", owner: "acme", name: "web" },
];

export const WORKFLOW_PATH = ".github/workflows/devdigest-review.yml";
export function previewFixture(workflow = "# DevDigest workflow v1\nname: DevDigest review\n") {
  return {
    files: [
      { path: ".devdigest/agents/sec-12345678.yaml", contents: "name: Security Reviewer\n", size: 24, editable: false },
      { path: ".devdigest/runner.mjs", contents: null, size: 1_300_000, editable: false },
      { path: WORKFLOW_PATH, contents: workflow, size: workflow.length, editable: true },
    ],
  };
}
