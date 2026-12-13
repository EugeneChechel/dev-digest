#!/usr/bin/env bash
# PreToolUse hook (Bash): hard gate before `git push`.
#
# A command hook, not a prompt rule: when Claude's Bash command runs `git push`, this hook runs ONE
# fixed check (`pnpm verify:l06` in server/: eval scoring, frozen snapshot, contract parity, eval
# routes) and denies the push when it fails. Any other command passes untouched.
#
# Safety: the command text is only pattern-matched, never executed or echoed; the test command is
# fixed here and does not come from the PR or the command. The deny reason carries only the names of
# failing test files, not test output, so it cannot leak env values or secrets. Every decision on a
# push is appended to .claude/hooks/push-gate.log (gitignored) with a timestamp and the verdict.
#
# Escape hatch for the human, never for the agent: PUSH_GATE_SKIP=1 in the user's own shell env.
# Tests: bash .claude/hooks/test_push_gate.sh
set -uo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
log="${PUSH_GATE_LOG:-$repo/.claude/hooks/push-gate.log}"

payload="$(cat)"
cmd="$(printf '%s' "$payload" | python3 -c '
import json, sys
try:
    print(json.load(sys.stdin).get("tool_input", {}).get("command", ""))
except Exception:
    print("")
')"

# `git push` as a command of its own: at a line start or after ; & | (, optionally with
# git options (`git -C dir push`). `echo "git push"` or `git log --grep push` do not match.
if ! printf '%s\n' "$cmd" | grep -Eq '(^|[;&|(])[[:space:]]*(env[[:space:]]+[^;&|]*)?git([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+push([[:space:]]|$)'; then
  exit 0
fi

stamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [[ "${PUSH_GATE_SKIP:-}" == "1" ]]; then
  echo "$stamp skip (PUSH_GATE_SKIP=1)" >>"$log"
  exit 0
fi

# The fixed check. A missing toolchain fails closed: an unchecked push is what the gate exists to stop.
# PUSH_GATE_CHECK replaces it only in the hook's own tests (it is read from the Claude Code process
# env, which a Bash command of the agent cannot set).
limit=""
for t in timeout gtimeout; do command -v "$t" >/dev/null 2>&1 && { limit="$t 600"; break; }; done
if [[ -n "${PUSH_GATE_CHECK:-}" ]]; then
  out="$(bash -c "$PUSH_GATE_CHECK" 2>&1)"
else
  out="$(cd "$repo/server" && $limit pnpm --silent verify:l06 2>&1)"
fi
status=$?

if [[ $status -eq 0 ]]; then
  echo "$stamp allow verify:l06 green" >>"$log"
  exit 0
fi

failed="$(printf '%s\n' "$out" | grep -Eo '(FAIL|×)[[:space:]]+[^ >]+\.test\.ts' | sed -E 's/^(FAIL|×)[[:space:]]+//' | sort -u | head -5 | tr '\n' ' ')"
[[ -z "$failed" ]] && failed="(verify:l06 exited $status; run it in server/ to see why)"
echo "$stamp deny verify:l06 exit=$status failing: $failed" >>"$log"

reason="git push blocked by .claude/hooks/push-gate.sh: 'cd server && pnpm verify:l06' failed (exit $status). Failing: $failed. Fix the tests, then push again. Do not bypass the gate."
python3 -c '
import json, sys
print(json.dumps({"hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": sys.argv[1],
}}))
' "$reason"
exit 0
