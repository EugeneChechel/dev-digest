"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import type { Verdict } from "@devdigest/shared";
import { usePrReviews } from "@/lib/hooks/reviews";
import { PrBrief } from "../PrBrief";
import { VerdictBanner } from "../VerdictBanner";
import { countBlockers } from "./helpers";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  baseRef: string;
}

export function OverviewTab({ prBody, prId, repoId, repoFullName, baseRef }: OverviewTabProps) {
  // Reviews come newest-first; same cached query as the page's findings tab.
  const latest = usePrReviews(prId).data?.[0] ?? null;
  return (
    <>
      {latest?.verdict && (
        <VerdictBanner
          verdict={latest.verdict as Verdict}
          summary={null}
          score={latest.score}
          findingsCount={latest.findings.length}
          blockers={countBlockers(latest.findings)}
          agentName={latest.agent_name}
        />
      )}
      {prId && <PrBrief prId={prId} repoId={repoId} repoFullName={repoFullName} baseRef={baseRef} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div className="border border-border rounded-lg bg-bg-elevated p-[18px] text-sm text-text-secondary whitespace-pre-wrap leading-[1.55]">
            {prBody}
          </div>
        </section>
      )}
    </>
  );
}
