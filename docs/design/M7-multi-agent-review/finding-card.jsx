function ActionRow({ onAccept, onDismiss, onEval, status }) {
  return React.createElement("div", { style: { display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" } },
    React.createElement(window.Button, { kind: "secondary", size: "sm", icon: "Check", onClick: onAccept }, "Accept"),
    React.createElement(window.Button, { kind: "ghost", size: "sm", icon: "X", onClick: onDismiss }, "Dismiss"),
    React.createElement(window.Button, { kind: "ghost", size: "sm", icon: "Brain" }, "Learn"),
    React.createElement(window.Button, { kind: "ghost", size: "sm", icon: "FlaskConical", onClick: onEval,
      title: status === "dismissed" ? "Create a 'must NOT comment' eval case from this dismissal" : "Create a 'must find' eval case from this finding" }, "Turn into eval case"),
    React.createElement(window.Button, { kind: "ghost", size: "sm", icon: "MessageSquare" }, "Reply to author"));
}

// build an eval-case seed from a finding + its disposition
function findingToSeed(f, status) {
  const dismissed = status === "dismissed";
  const lineRange = f.start_line === f.end_line ? String(f.start_line) : f.start_line + "-" + f.end_line;
  const slug = (f.title || "finding").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 34);
  return {
    direction: dismissed ? "negative" : "positive",
    name: (dismissed ? "no-" : "must-find-") + slug,
    file: f.file, line: f.start_line, lineRange,
    title: f.title, severity: f.severity, category: f.category,
    assertion: dismissed
      ? "MUST NOT comment on " + f.file + ":" + lineRange + " (" + f.title + ")"
      : "MUST find \u201C" + f.title + "\u201D at " + f.file + ":" + lineRange,
    expected: dismissed
      ? "[]  // dismissed \u2014 agent must produce no finding here"
      : JSON.stringify([{ severity: f.severity, category: f.category, title: f.title, file: f.file, start_line: f.start_line }], null, 2),
  };
}

function CodeBlock({ children, label }) {
  return React.createElement("div", { style: { borderRadius: 6, border: "1px solid var(--border)", overflow: "hidden", marginTop: 8 } },
    label && React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "5px 10px", background: "var(--bg-surface)", borderBottom: "1px solid var(--border)", fontSize: 11, color: "var(--text-muted)" } },
      React.createElement("span", null, label),
      React.createElement(window.Icon.Copy, { size: 12, style: { cursor: "pointer" } })),
    React.createElement("pre", { className: "mono", style: { margin: 0, padding: "10px 12px", fontSize: 12, lineHeight: 1.6, background: "var(--bg-surface)", overflowX: "auto", color: "var(--text-primary)" } }, children));
}

const FINDING_STATUS_META = {
  open:      { c: "var(--text-muted)", bg: "transparent", icon: "Dot", label: "Open" },
  accepted:  { c: "var(--ok)", bg: "var(--ok-bg)", icon: "Check", label: "Accepted" },
  dismissed: { c: "var(--text-muted)", bg: "var(--bg-hover)", icon: "X", label: "Dismissed" },
};

function FindingCard({ f, idx, focused, status }) {
  const [expanded, setExpanded] = React.useState(idx === 0);
  const [st, setSt] = React.useState(status || "open");
  const [evalSeed, setEvalSeed] = React.useState(null);
  React.useEffect(() => { if (status) setSt(status); }, [status]);
  const accepted = st === "accepted";
  const dismissed = st === "dismissed";
  const dim = accepted || dismissed;
  const sm = FINDING_STATUS_META[st];
  const s = window.SEV[f.severity];
  return React.createElement("div", {
    style: {
      borderRadius: 8, border: "1px solid " + (focused ? s.c : "var(--border)"),
      borderLeft: "3px solid " + (dismissed ? "var(--border-strong)" : s.c), background: "var(--bg-elevated)", overflow: "hidden",
      opacity: dim ? 0.6 : 1, transition: "opacity .2s, border-color .12s",
      boxShadow: focused ? "0 0 0 1px " + s.c : "none",
    },
  },
    React.createElement("div", { onClick: () => setExpanded((e) => !e), style: { display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", cursor: "pointer" } },
      React.createElement("div", { style: { paddingTop: 1 } }, React.createElement(window.SeverityBadge, { severity: f.severity, compact: true })),
      React.createElement("div", { style: { flex: 1, minWidth: 0 } },
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
          React.createElement("span", { style: { fontSize: 13.5, fontWeight: 600, color: dim ? "var(--text-muted)" : "var(--text-primary)", textDecoration: accepted ? "line-through" : "none" } }, f.title),
          React.createElement(window.CategoryTag, { category: f.category }),
          st !== "open" && React.createElement(window.Badge, { color: sm.c, bg: sm.bg, icon: sm.icon }, sm.label)),
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginTop: 4 } },
          React.createElement(window.MonoLink, null, f.file + ":" + (f.start_line === f.end_line ? f.start_line : f.start_line + "-" + f.end_line)),
          React.createElement(window.ConfidenceNum, { value: f.confidence }))),
      React.createElement(window.Icon.ChevronDown, { size: 16, style: { color: "var(--text-muted)", transform: expanded ? "rotate(180deg)" : "none", transition: "transform .15s", marginTop: 2, flexShrink: 0 } })),
    expanded && React.createElement("div", { style: { padding: "0 14px 14px", borderTop: "1px solid var(--border)", marginTop: 0, paddingTop: 12 } },
      f.kind === "lethal_trifecta" && React.createElement("div", { style: { marginBottom: 12 } }, React.createElement(TrifectaVenn, { components: f.trifecta_components })),
      React.createElement("div", { style: { fontSize: 13, lineHeight: 1.6, color: "var(--text-secondary)" } }, window.mdLite(f.rationale)),
      f.suggestion && React.createElement("div", { style: { marginTop: 12 } },
        React.createElement("div", { style: { fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", color: "var(--text-muted)", marginBottom: 6, textTransform: "uppercase" } }, "Suggested fix"),
        React.createElement("div", { style: { fontSize: 13, lineHeight: 1.6, color: "var(--text-secondary)" } }, window.mdLite(f.suggestion))),
      React.createElement(ActionRow, { status: st, onAccept: () => setSt("accepted"), onDismiss: () => setSt("dismissed"), onEval: () => setEvalSeed(findingToSeed(f, st)) }),
      evalSeed && window.EvalCaseEditor && React.createElement(window.EvalCaseEditor, { seed: evalSeed, onClose: () => setEvalSeed(null) })));
}

