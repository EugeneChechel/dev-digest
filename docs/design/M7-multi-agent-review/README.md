# M7 — Multi-Agent Review: design extract

Source: `DevDigest Design (standalone) (7).html` (user's export, 2026-12-16). It is newer than the
root bundle, which has no Configure run, no empty state and no agent checkboxes in the dropdown.
Only the parts related to multi-agent review are copied; the files are design source, not product code.

| File | Shows | Artboards |
|------|-------|-----------|
| `screen_multiagent.jsx` | Configure run (PR picker, agent cards, estimate), empty states, Columns, Tabs + detail, "Where agents disagree" | Multi-Agent · configure run; Multi-Agent · empty (no PR chosen yet); Columns (results); Tabs + detail (results); Multi-Agent · no agents |
| `run-review-dropdown.jsx` | "Pick agents to run" dropdown on the PR page | PR Detail, Pull Requests |
| `finding-card.jsx` | Finding detail: confidence, suggested fix, actions | used by Tabs + detail |
| `screen_trace.jsx` | Run Trace / Live Log drawer (already built; context only) | Run Trace · completed, live log |
| `mock-data.jsx` | Mock agents and conflicts assumed by the screens | — |

The Compose Review drawer is a different feature and is not included.
