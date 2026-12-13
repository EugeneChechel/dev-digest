/* EvalCaseAction — "Turn into eval case" on every finding card, "In eval set" once it has a case
   (SPEC-22 AC-1…AC-4, revised 2026-12-13). A decided finding opens the case modal directly: accepted →
   must_find, dismissed → must_not_flag draft. An undecided one first asks which expectation the case
   keeps and records that decision (must_find = Accept, must_not_flag = Dismiss), then opens the modal.
   The case's agent is resolved lazily through `GET /eval-cases/:id` (plan A-8). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { EvalCaseModal } from "@/components/eval-case-modal";
import { evalsTabHref } from "@/lib/eval";
import { useEvalCase } from "@/lib/hooks/eval";
import { useFindingAction } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";

interface Props {
  finding: FindingRecord;
  /** PR of the finding: its review list is refreshed after Save. */
  prId?: string | null;
}

export function EvalCaseAction({ finding, prId }: Props) {
  const t = useTranslations("eval");
  const [open, setOpen] = React.useState(false);
  const [choosing, setChoosing] = React.useState(false);
  // The vendored Button is not ref-forwarding: wrap it to put focus back after the modal closes.
  const wrapRef = React.useRef<HTMLSpanElement>(null);
  const decided = !!finding.accepted_at || !!finding.dismissed_at;

  // The modal stays mounted while the finding refetches (decision, then eval_case_id) under it.
  const modal = open && (
    <EvalCaseModal
      mode="draft"
      findingId={finding.id}
      prId={prId}
      onClose={() => setOpen(false)}
      onReturnFocus={() => wrapRef.current?.querySelector("button")?.focus()}
    />
  );

  if (finding.eval_case_id && !open) return <InEvalSetLink caseId={finding.eval_case_id} title={finding.title} />;

  if (choosing && !decided) {
    return (
      <ExpectationChooser
        finding={finding}
        prId={prId}
        onCancel={() => setChoosing(false)}
        onDecided={() => {
          setChoosing(false);
          setOpen(true);
        }}
      />
    );
  }

  return (
    <>
      <span ref={wrapRef} className="inline-flex">
        <Button
          kind="ghost"
          size="sm"
          icon="FlaskConical"
          aria-label={t("card.addAria", { title: finding.title })}
          onClick={() => (decided ? setOpen(true) : setChoosing(true))}
        >
          {t("card.add")}
        </Button>
      </span>
      {modal}
    </>
  );
}

/** Undecided finding: which expectation the case keeps; records it as Accept or Dismiss first. */
function ExpectationChooser({
  finding,
  prId,
  onCancel,
  onDecided,
}: Props & { onCancel: () => void; onDecided: () => void }) {
  const t = useTranslations("eval");
  const decide = useFindingAction();
  const pick = async (action: "accept" | "dismiss") => {
    try {
      await decide.mutateAsync({ findingId: finding.id, action, prId: prId ?? undefined });
      onDecided();
    } catch {
      notify.error(t("card.decideFailed"));
    }
  };
  return (
    <span role="group" aria-label={t("card.chooseAria", { title: finding.title })} className="inline-flex flex-wrap items-center gap-1">
      <span className="px-1 text-xs text-text-secondary">{t("card.chooseLabel")}</span>
      <Button kind="secondary" size="sm" icon="Check" disabled={decide.isPending} onClick={() => void pick("accept")}>
        {t("card.chooseMustFind")}
      </Button>
      <Button kind="secondary" size="sm" icon="X" disabled={decide.isPending} onClick={() => void pick("dismiss")}>
        {t("card.chooseMustNotFlag")}
      </Button>
      <Button kind="ghost" size="sm" disabled={decide.isPending} onClick={onCancel}>
        {t("card.chooseCancel")}
      </Button>
    </span>
  );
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
