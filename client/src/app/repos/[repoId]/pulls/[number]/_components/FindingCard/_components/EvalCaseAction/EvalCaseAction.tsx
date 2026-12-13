/* EvalCaseAction — "Add to eval set" on a decided finding, "In eval set" once it has a case
   (SPEC-22 AC-1…AC-4). The case's agent is resolved lazily through `GET /eval-cases/:id` (plan A-8). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { EvalCaseModal } from "@/components/eval-case-modal";
import { evalsTabHref } from "@/lib/eval";
import { useEvalCase } from "@/lib/hooks/eval";

interface Props {
  finding: FindingRecord;
  /** PR of the finding: its review list is refreshed after Save. */
  prId?: string | null;
}

export function EvalCaseAction({ finding, prId }: Props) {
  const decided = !!finding.accepted_at || !!finding.dismissed_at;
  if (finding.eval_case_id) return <InEvalSetLink caseId={finding.eval_case_id} title={finding.title} />;
  if (!decided) return null;
  return <AddToEvalSet finding={finding} prId={prId} />;
}

function InEvalSetLink({ caseId, title }: { caseId: string; title: string }) {
  const t = useTranslations("eval");
  const evalCase = useEvalCase(caseId);
  const agentId = evalCase.data?.agent_id;
  const cls = "inline-flex items-center px-2 text-xs font-semibold text-accent-text";
  if (!agentId) return <span className={cls}>{t("card.inSetLoading")}</span>;
  return (
    <Link href={evalsTabHref(agentId)} aria-label={t("card.inSetAria", { title })} className={`${cls} underline`}>
      {t("card.inSet")}
    </Link>
  );
}

function AddToEvalSet({ finding, prId }: Props) {
  const t = useTranslations("eval");
  const [open, setOpen] = React.useState(false);
  // The vendored Button is not ref-forwarding: wrap it to put focus back after the modal closes.
  const wrapRef = React.useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={wrapRef} className="inline-flex">
        <Button
          kind="ghost"
          size="sm"
          icon="Plus"
          aria-label={t("card.addAria", { title: finding.title })}
          onClick={() => setOpen(true)}
        >
          {t("card.add")}
        </Button>
      </span>
      {open && (
        <EvalCaseModal
          mode="draft"
          findingId={finding.id}
          prId={prId}
          onClose={() => setOpen(false)}
          onReturnFocus={() => wrapRef.current?.querySelector("button")?.focus()}
        />
      )}
    </>
  );
}
