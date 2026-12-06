/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line, highestSeverity } from "../helpers";
import { SEVERITY_STRIPE_CLASS, SEVERITY_TEXT_CLASS, TARGET_LINE_CLASS } from "../constants";
import type { DiffFindingApi } from "../findings";
import { s, lineRowFor, lineSignFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  lineFindings,
  findings,
  isTarget = false,
  rowRef,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  lineFindings?: FindingRecord[];
  findings?: DiffFindingApi;
  /** Deep-link target line: highlighted and focusable. */
  isTarget?: boolean;
  rowRef?: React.Ref<HTMLDivElement>;
}) {
  const t = useTranslations("shell");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;
  const sev = findings && lineFindings?.length ? highestSeverity(lineFindings) : null;

  return (
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        ref={rowRef}
        style={lineRowFor(ln.kind)}
        className={[sev ? SEVERITY_STRIPE_CLASS[sev] : "", isTarget ? TARGET_LINE_CLASS : ""].filter(Boolean).join(" ") || undefined}
        {...(isTarget ? { tabIndex: -1, role: "group", "aria-label": t("diffViewer.targetLine") } : {})}
      >
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {sev && (
          <span className={`shrink-0 pr-3 text-[11px] font-semibold uppercase ${SEVERITY_TEXT_CLASS[sev]}`}>
            {t(`diffViewer.findingLabel.${sev}`)}
          </span>
        )}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {findings &&
        findings.show &&
        lineFindings?.map((f) => (
          <div key={f.id} className="mx-3.5 mb-2 ml-[58px] mt-1.5">
            {findings.renderFinding(f)}
          </div>
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
