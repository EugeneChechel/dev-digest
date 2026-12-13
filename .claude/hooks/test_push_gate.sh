#!/usr/bin/env bash
# Table test for push-gate.sh: which commands are gated, and allow / deny on the check result.
# Run from the repo root: bash .claude/hooks/test_push_gate.sh
set -uo pipefail
hook="$(cd "$(dirname "$0")" && pwd)/push-gate.sh"
fails=0

run() { # $1 command, $2 check command → prints "deny" | "allow"
  local json
  json="$(python3 -c 'import json,sys; print(json.dumps({"tool_name":"Bash","tool_input":{"command":sys.argv[1]}}))' "$1")"
  if PUSH_GATE_LOG=/dev/null PUSH_GATE_CHECK="$2" bash "$hook" <<<"$json" | grep -q '"permissionDecision": "deny"'; then echo deny; else echo allow; fi
}
expect() { # $1 want, $2 command, $3 check
  local got; got="$(run "$2" "$3")"
  if [[ "$got" == "$1" ]]; then echo "ok   $1  $2"; else echo "FAIL want $1 got $got: $2"; fails=$((fails+1)); fi
}

RED='echo "FAIL  test/eval-scoring.test.ts"; exit 1'
GREEN='exit 0'

expect deny  'git push'                                   "$RED"
expect deny  'git push origin feature/L06'               "$RED"
expect deny  'git add -A && git commit -m x && git push' "$RED"
expect deny  'git -C ../dev-digest-demo-evals push'      "$RED"
expect deny  'cd server; git push --force-with-lease'    "$RED"
expect allow 'git push'                                   "$GREEN"
expect allow 'git status'                                 "$RED"
expect allow 'git log --grep push'                        "$RED"
expect allow 'echo "remember to git push"'                "$RED"
expect allow 'git pushx'                                  "$RED"

[[ $fails -eq 0 ]] && echo "all passed" || { echo "$fails failed"; exit 1; }
