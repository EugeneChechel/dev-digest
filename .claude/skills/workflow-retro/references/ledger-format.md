# Ledger entry format

File: `docs/retro/ledger.md`. Append-only; newest entry at the bottom. One entry per retro: a
human part and **one** machine line `<!-- retro-data {...} -->` (single-line JSON) that
`scripts/ledger.mjs` reads for follow-ups, scorecards, reviewer precision and trends.

```markdown
## YYYY-MM-DD · <workflow> · <slug>

- **Session:** <id or "in-context"> · **Mode:** in-context | deep · **Run dir:** <path or —>
- **Agents launched:** <n> · **Tokens:** <n or n/a> (main <n or n/a>, agents <n>) · **Cost:** <$ or n/a> · **Cache hit:** <% or n/a>
- **Time:** wall <m> · agents <m> (parallel saving <m>) · waiting for user <m>
- **Outcome:** <one line: what was produced, final status>

| # | Agent | Purpose | Tokens | Cost | Tools | Duration | Spawn overhead | Result |
|---|---|---|---|---|---|---|---|---|
| 1 | spec-creator | analysis | 3.1M | $1.60 | 42 | 4.2m | 25.7k | 9 Q, 16 P |

**Scores:** Outcome 5 · First-pass 4 · Cost 3 · Handoff 4 · Flow 5 · Friction 3 · Human load 5 · Review precision n/a

**Went well:** <bullets>
**Difficulties:** <bullets with evidence>
**Duplication:** <bullets>
**Misses:** <bullets>
**Reviewers:** <per reviewer: accepted / rejected / deferred, noisy finding types> (omit if none ran)

**Follow-up of earlier proposals:**
- `<ref>` · applied | not_applied | rejected | superseded · effect on its metric: <before → after or "not measurable yet">

**Proposals:**
- P1 · `<target file>` · <change> · evidence: <…> · metric: <what should move> · effect: <…> · effort S|M|L

**Module insights:**
- `<module>` · <lesson in one or two sentences>

**Trend vs previous <workflow> entries:** <one line or "first entry">

<!-- retro-data {"date":"YYYY-MM-DD", ...} -->
```

## retro-data schema

Single line, valid JSON. Unknown values are `null`; never invent numbers (in-context mode has
no main-session tokens or cost).

```json
{
  "date": "2026-12-05", "workflow": "new-spec", "slug": "project-context",
  "session": "4544ea03-…", "mode": "deep",
  "totals": { "agents": 2, "tokens": 6089304, "cost_usd": 4.66, "cache_hit": 0.95,
              "wall_min": 17.2, "agents_min": 9.0, "parallel_saving_min": 0, "user_wait_min": 5.4 },
  "scores": { "outcome": 5, "first_pass": 4, "cost": 3, "handoff": 4, "flow": 5, "friction": 3,
              "human_load": 5, "review_precision": null },
  "agents": [
    { "type": "spec-creator", "purpose": "analysis", "tokens": 3107741, "cost_usd": 1.60,
      "tool_uses": 42, "duration_min": 4.2, "spawn_overhead": 25665, "hook_denials": 2,
      "result": "ok", "rework": false }
  ],
  "reviewers": [ { "reviewer": "code-review", "accepted": 3, "rejected": 1, "deferred": 0 } ],
  "proposals": [ { "id": "P1", "target": ".claude/agents/spec-creator.md", "summary": "…",
                   "metric": "spec-creator hook_denials", "effort": "S" } ],
  "followups": [ { "ref": "2026-12-01/run-plan/mcp-server#P2", "status": "applied", "effect": "…" } ]
}
```

- `result`: `ok` | `blocked` | `questions` (returned «Потрібні уточнення» or similar) | `failed`.
- `rework`: true when the agent ran in `Режим: fix`, or was rerun because of its own gap.
- `reviewers[].reviewer`: `code-review`, `security-review`, `architecture-reviewer`,
  `plan-verifier`. «Accepted» = the user agreed it must be fixed (fixed or queued),
  «rejected» = dismissed as wrong or noise, «deferred» = accepted as a known/pre-existing issue.
- Proposal ref = `<date>/<workflow>/<slug>#<id>`; `followups[].status` closes it unless
  `not_applied`. Never edit an old entry: report the status in a new entry's `followups`.
