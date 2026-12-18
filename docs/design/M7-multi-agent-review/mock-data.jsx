const PERSONAS = [
  { name: "Security", icon: "Shield", color: "#ef4444", score: 38, duration_ms: 8200, cost: 0.06,
    summary: "Two critical exposures: a committed live key and an SSRF-shaped webhook forwarder. Block.",
    findings: [FINDINGS[0], FINDINGS[1], FINDINGS[3]] },
  { name: "Performance", icon: "Zap", color: "#f59e0b", score: 64, duration_ms: 7400, cost: 0.05,
    summary: "N+1 in the user list will bite under the new limiter. Redis round-trip is acceptable.",
    findings: [FINDINGS[2], { id: "p_perf1", severity: "SUGGESTION", category: "perf", title: "Pipeline INCR+EXPIRE into one round-trip", file: "src/middleware/ratelimit.ts", start_line: 27, end_line: 28, confidence: 0.6, rationale: "Two sequential Redis calls per request can be a single `MULTI`/pipeline.", suggestion: "Use `redis.multi().incr(key).expire(key, WINDOW).exec()`." }] },
  { name: "Junior Mentor", icon: "Lightbulb", color: "#3b82f6", score: 72, duration_ms: 6900, cost: 0.04,
    summary: "Readable change. A couple of naming + magic-number nits worth fixing before merge.",
    findings: [FINDINGS[4], FINDINGS[5]] },
  { name: "Customer-Facing", icon: "Users", color: "#8b5cf6", score: 58, duration_ms: 7100, cost: 0.05,
    summary: "Missing Retry-After breaks well-behaved client back-off — a real DX regression.",
    findings: [FINDINGS[3], { id: "p_cf1", severity: "WARNING", category: "bug", title: "429 body has no machine-readable error code", file: "src/middleware/ratelimit.ts", start_line: 52, end_line: 52, confidence: 0.66, rationale: "Clients can't distinguish rate-limit from other 4xx without a body `code`.", suggestion: "Return `{ code: 'rate_limited', retry_after: n }`." }] },
  { name: "Architecture", icon: "Boxes", color: "#10b981", score: 69, duration_ms: 9100, cost: 0.07,
    summary: "Second Redis connection duplicates the session-cache client. Consolidate on the singleton.",
    findings: [{ id: "p_arch1", severity: "WARNING", category: "style", title: "Duplicate Redis connection", file: "src/middleware/ratelimit.ts", start_line: 4, end_line: 4, confidence: 0.83, rationale: "A new `new Redis()` is constructed here, but `src/lib/redis.ts` already exports a shared client (see PR #356).", suggestion: "Import the shared `redis` singleton from `src/lib/redis.ts`." }, FINDINGS[2]] },
];

const PERSONA_CONFLICTS = [
  { file: "src/middleware/ratelimit.ts", line: 28, title: "Magic number 3600",
    takes: [
      { persona: "Junior Mentor", verdict: "SUGGESTION", note: "Extract for readability." },
      { persona: "Security", verdict: "ignored", note: "Not a security concern." },
      { persona: "Architecture", verdict: "ignored", note: "Cosmetic; out of scope for arch review." },
    ] },
  { file: "src/middleware/ratelimit.ts", line: 52, title: "429 response shape",
    takes: [
      { persona: "Customer-Facing", verdict: "WARNING", note: "Needs machine-readable code + Retry-After." },
      { persona: "Performance", verdict: "ignored", note: "No perf impact." },
      { persona: "Security", verdict: "ignored", note: "No security impact." },
    ] },
];

