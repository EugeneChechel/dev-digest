/* Test harness for the Conventions Extractor page: providers (real RepoProvider, TanStack Query,
   ToastProvider, next-intl with every namespace the tree reads) and fixtures that follow the
   `ConventionCandidatesResponse` contract. The fetch boundary is mocked with `mockApi`. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ConventionCandidate, ConventionCandidatesResponse, ConventionScan } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import { ToastProvider } from "@/lib/toast";
import conventions from "../../messages/en/conventions.json";
import skills from "../../messages/en/skills.json";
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

export function renderConventions(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="en"
        now={new Date("2026-12-10T10:00:00Z")}
        timeZone="UTC"
        messages={{ conventions, skills, shell, common }}
      >
        <RepoProvider>
          <ToastProvider>{ui}</ToastProvider>
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function candidate(over: Partial<ConventionCandidate> = {}): ConventionCandidate {
  return {
    id: "c1",
    rule: "Use strict TypeScript",
    category: "typescript",
    evidence_path: "tsconfig.json",
    evidence_start_line: 3,
    evidence_end_line: 3,
    evidence_snippet: '"strict": true,',
    confidence: 0.9,
    status: "pending",
    accepted: false,
    edited: false,
    skill: null,
    ...over,
  };
}

export function scanFixture(over: Partial<ConventionScan> = {}): ConventionScan {
  return {
    id: "s1",
    status: "done",
    started_at: "2026-12-10T09:00:00Z",
    finished_at: "2026-12-10T09:00:20Z",
    sha: "abc1234def",
    sampled_files: 7,
    skipped_files: 0,
    index_status: "full",
    proposed: 3,
    kept: 3,
    dropped: {
      path_not_sampled: 0,
      snippet_not_found: 0,
      snippet_too_long: 0,
      invalid: 0,
      secret_like: 0,
      duplicate: 0,
      over_limit: 0,
    },
    error: null,
    provider: "openai",
    model: "gpt-5.4",
    llm_calls: 1,
    tokens_in: 100,
    tokens_out: 50,
    cost_usd: 0.01,
    ...over,
  };
}

export function responseFixture(over: Partial<ConventionCandidatesResponse> = {}): ConventionCandidatesResponse {
  return {
    repo_id: "r1",
    full_name: "acme/payments-api",
    scan: scanFixture(),
    stale: false,
    candidates: [],
    ...over,
  };
}
