# Spec: Intent layer (client)
Spec ID: SPEC-07
Status: implemented
Supersedes: —
Milestone: M3 · Related: SPEC-06 ([specs/server/M3-intent-layer.md](../server/M3-intent-layer.md)) · Design: `screen_pr_detail.jsx` → `IntentBlock`, artboard "PR Detail · Overview (Brief)"

## Problem and user
A reviewer opening a PR doesn't see what it is meant to do, what it deliberately
leaves out, which risk areas it touches, how sure we are, or which sources that
came from. The PR page should show the derived intent.

## Goals / Non-goals
**Goals**
- G-1 A "PR Brief" section on the PR page `?tab=overview`, above the description: a two-column grid whose first column is the INTENT card.
- G-2 Empty, error and stale states with derive / re-derive actions.
- G-3 An Intent block in the run trace drawer's Prompt assembly.

**Non-goals**
- NG-1 The Blast Radius card (M4, SPEC-12).
- NG-2 Editing the intent by hand.
- NG-3 Per-locale copy beyond `en`.

## User stories
- US-1 As a reviewer, I want the PR's intent, scope and risks at the top of Overview, so that I review against the purpose. (→ AC-1)
- US-2 As a reviewer, I want confidence, freshness and sources, so that I know how far to trust it. (→ AC-2, AC-3, AC-4)
- US-3 As a reviewer, I want to derive intent when there is none, so that I don't need to run a review first. (→ AC-5, AC-6)

## Acceptance criteria (EARS)
- [ ] AC-1 WHEN a stored intent exists, the INTENT card shall render the italic quoted one-sentence intent, "✓ In scope" and "✕ Out of scope" bullet columns, "Risk areas" chips (icon by kind + label), the confidence badge (high / medium / low) and "Derived with {model} · {cost}".
- [ ] AC-2 WHEN `inferred: true`, the INTENT card shall show the "Inferred from code changes" note.
- [ ] AC-3 WHEN `stale: true`, the INTENT card shall show the "Out of date" badge.
- [ ] AC-4 The INTENT card shall show a collapsible "Sources (n)" list with every source's kind · ref · status · note.
- [ ] AC-5 WHEN the response is `intent: null`, the INTENT card shall show an explanation and a "Derive intent" button; WHEN the user clicks it, the client shall call `POST /pulls/:id/intent` and render the result.
- [ ] AC-6 WHEN the user clicks Re-derive, the client shall call `POST /pulls/:id/intent` and render the result.
- [ ] AC-7 IF loading the intent fails, THEN the INTENT card shall show a message and Retry; IF deriving fails, THEN it shall show an inline error message.
- [ ] AC-8 WHEN `prompt_assembly.intent` is set, the run trace drawer shall show an "Intent" block with confidence · model · cached/computed meta.
- [ ] AC-9 The Settings → Models "PR Review · Intent" row shall show the default `gpt-4.1-mini`.

## Edge cases
- EC-1 No intent yet → empty state with Derive (→ AC-5).
- EC-2 Intent from an older head SHA → "Out of date" (→ AC-3).
- EC-3 No description → inferred note (→ AC-2).
- EC-4 Load error vs derive error → Retry vs inline message (→ AC-7).
- EC-5 Trace without intent → no Intent block (→ AC-8).

## Non-functional requirements
- NFR-1 i18n — Copy in `messages/en/brief.json` (`prBrief`, `intent.*`) and `messages/en/runs.json` (`trace.prompt.intent*`).
- NFR-2 architecture — Data via `src/lib/hooks/intent.ts` (`intentKeys`, `usePrIntent`, `useDeriveIntent`).

## Inputs and provenance
| Input | Source (module · route / contract / table) | Source of truth | Notes |
|---|---|---|---|
| Intent | `GET /pulls/:id/intent` → `PrIntentResponse` | server (SPEC-06) | never calls a model |
| Derive | `POST /pulls/:id/intent` | server | calls the intent model; 502 on failure |
| Trace intent | `GET /runs/:id/trace` → `prompt_assembly.intent` | server | — |

## Untrusted inputs
| Input | Why untrusted | Required handling | AC |
|---|---|---|---|
| Intent text, scope bullets, source refs and notes | Derived by an LLM from PR-author text | Rendered as text through React (no HTML injection) | AC-1, AC-4 |

## Open questions
—
