# Analysis checklist (phase `analysis`)

Each finding becomes a question `Q-n` (the user decides) or a proposal `P-n` (you
recommend), with evidence (`path:line`, design file or artboard) and a recommendation.
An empty group is "—"; never invent findings for volume.

## 1. Design gaps
- Happy-path-only screens; elements with no behaviour (where a click leads, what a button does).
- Copy and numbers the data can't produce; design fields missing from `@devdigest/shared` (compare `data.jsx` / `data2.jsx`).
- Screens or states shown in one artboard and absent in another.

## 2. UI state matrix (per screen / card)

| State | Ask |
|---|---|
| Ideal | Which fields, order, truncation? |
| Empty | No data yet vs nothing found: different copy and next action? |
| Loading | Skeleton or spinner; what stays interactive? |
| Error (load) | Message, Retry, what stays visible? |
| Error (action) | Inline vs toast; is user input kept? |
| Partial / degraded | Honest badge + reason + repair action (e.g. Resync)? |
| Stale | How is "out of date" shown and refreshed? |
| Large | Long lists, long names, huge / zero numbers: cap, paginate, "N more"? |
| Live | SSE / polling updates; races with user actions; no reload needed? |

## 3. Corner cases and unwanted behaviour
Invalid and boundary input; limits (size, count, rate limit); repeated and parallel
actions; cancel; missing token or key; GitHub or LLM down; PR without files, review
or index; another workspace (404); deleted or changed entities; new head SHA.

## 4. Communication between modules
Owner and source of truth of each datum; routes, contracts (both shared copies),
SSE events, jobs, MCP tools involved; call order; sync vs async; model call or not
(default: not); behaviour when a neighbour is down or returns an old format. Draw it
as a `sequenceDiagram` when there is more than one hop.

## 5. UX (Nielsen heuristics, short)
Visibility of status · match with the reviewer's language · user control (undo,
cancel) · consistency with existing screens · error prevention (keep input, confirm
destructive) · recognition over recall · fewer steps · honest empty / degraded
states with a next action. Each proposal states its cost (scope added).

## 6. a11y (WCAG 2.2 AA) and i18n
Keyboard reach and order, visible focus, aria labels for icon-only controls, colour
is never the only signal (severity dots need text / icon), contrast; all copy via
`next-intl` (`messages/en/*.json`), number and date formats, plurals.

## 7. Untrusted inputs
PR text, diff, repo files, LLM output, branch names, uploads, third-party API text:
wrapping (`wrapUntrusted()`, `<devdigest-data>`), escaping, size caps, Zod validation,
no secrets or local paths in output. Read `.claude/skills/security/SKILL.md` when the
feature takes uploads, auth or user-controlled URLs.

## 8. Non-functional
Performance (p95 or a hard cap), cost (model calls per action), compatibility (old
data / traces), observability (log line, trace field), rate limits, hermetic tests.
