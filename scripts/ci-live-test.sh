#!/usr/bin/env bash
# Live check of Export to CI on a real GitHub repo (the lab's "Перевірка" list).
#
#   scripts/ci-live-test.sh <owner/repo> [options]
#
# Before: export an agent from the studio with "Open a PR" and merge that PR, so the
# workflow is on the default branch. Needs gh (logged in), jq and curl.
#
# What it does: checks the workflow and the OPENROUTER_API_KEY secret, opens a test PR
# with an obvious CRITICAL bug, waits for the DevDigest job, then checks:
#   result posted on the PR · artifact matches the repo id and commit · a CRITICAL
#   finding makes the check red · no key in logs or artifact · the run reaches the studio
#
# Options:
#   --require-check       create a ruleset that makes the "review" check required (changes repo settings)
#   --secret-from-studio  if the repo secret is missing, set it from ~/.devdigest/secrets.json
#                         (otherwise gh asks for the value; the script never prints it)
#   --check-reuse         re-run the job and check that the result is reused (no model cost)
#   --cleanup             close the test PR and delete its branch at the end
#   --api <url>           studio API for the refresh check (default http://localhost:3001; "none" skips)
#   --timeout <minutes>   how long to wait for a job (default 20)
set -euo pipefail

WORKFLOW=devdigest-review.yml
BOT=github-actions[bot]
RULESET="DevDigest review required"

usage() { sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

REPO="${1:-}"; [[ -z "$REPO" || "$REPO" == -* ]] && usage 1; shift
REQUIRE=0; FROM_STUDIO=0; REUSE=0; CLEANUP=0; API=http://localhost:3001; TIMEOUT_MIN=20
while [[ $# -gt 0 ]]; do
  case "$1" in
    --require-check) REQUIRE=1 ;;
    --secret-from-studio) FROM_STUDIO=1 ;;
    --check-reuse) REUSE=1 ;;
    --cleanup) CLEANUP=1 ;;
    --api) API="$2"; shift ;;
    --timeout) TIMEOUT_MIN="$2"; shift ;;
    -h|--help) usage 0 ;;
    *) echo "unknown option: $1" >&2; usage 1 ;;
  esac
  shift
done

for bin in gh jq curl; do command -v "$bin" >/dev/null || { echo "needs $bin" >&2; exit 1; }; done
gh auth status >/dev/null 2>&1 || { echo "gh is not logged in: run 'gh auth login'" >&2; exit 1; }

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
RESULTS=()
pass() { RESULTS+=("PASS  $1"); echo "  ✓ $1"; }
fail() { RESULTS+=("FAIL  $1"); echo "  ✗ $1"; }
skip() { RESULTS+=("SKIP  $1"); echo "  – $1"; }
step() { echo; echo "== $1"; }

studio_key() {
  # The key is only compared, never printed.
  if [[ -n "${OPENROUTER_API_KEY:-}" ]]; then printf %s "$OPENROUTER_API_KEY"; return; fi
  local f="$HOME/.devdigest/secrets.json"
  [[ -f "$f" ]] && jq -r '.OPENROUTER_API_KEY // empty' "$f"
}

# ---------------------------------------------------------------------------
step "Repository $REPO"
REPO_ID="$(gh api "repos/$REPO" --jq .id)"
DEFAULT="$(gh api "repos/$REPO" --jq .default_branch)"
echo "  id $REPO_ID, default branch $DEFAULT"
if gh api "repos/$REPO/contents/.github/workflows/$WORKFLOW?ref=$DEFAULT" >/dev/null 2>&1; then
  pass "workflow $WORKFLOW is on $DEFAULT"
else
  fail "workflow $WORKFLOW is not on $DEFAULT: merge the devdigest/ci PR first"
  printf '%s\n' "${RESULTS[@]}"; exit 1
fi
POST_AS="$(gh api "repos/$REPO/contents/.github/workflows/$WORKFLOW?ref=$DEFAULT" --jq .content | base64 -d | sed -n 's/.*--post-as \([a-z_]*\).*/\1/p' | head -1)"
echo "  post mode: ${POST_AS:-unknown}"

step "Secret OPENROUTER_API_KEY"
if gh secret list -R "$REPO" --json name --jq '.[].name' | grep -qx OPENROUTER_API_KEY; then
  pass "repo secret exists"
elif [[ $FROM_STUDIO == 1 ]]; then
  KEY="$(studio_key)"; [[ -n "$KEY" ]] || { fail "no OPENROUTER_API_KEY in ~/.devdigest/secrets.json"; exit 1; }
  printf %s "$KEY" | gh secret set OPENROUTER_API_KEY -R "$REPO" >/dev/null && pass "repo secret set from the studio"
else
  echo "  gh will ask for the value (hidden):"
  gh secret set OPENROUTER_API_KEY -R "$REPO" && pass "repo secret set"
fi

if [[ $REQUIRE == 1 ]]; then
  step "Required check"
  if gh api "repos/$REPO/rulesets" --jq '.[].name' 2>/dev/null | grep -qx "$RULESET"; then
    pass "ruleset '$RULESET' exists"
  elif gh api "repos/$REPO/rulesets" -X POST --input - >/dev/null 2>"$TMP/ruleset.err" <<JSON
{"name":"$RULESET","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},
 "rules":[{"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":false,
   "required_status_checks":[{"context":"review"}]}}]}
JSON
  then
    pass "ruleset '$RULESET' created: the 'review' check is required on $DEFAULT"
  else
    fail "could not create the ruleset (private repos on a free plan have no rulesets): $(head -c 200 "$TMP/ruleset.err")"
  fi
fi

# ---------------------------------------------------------------------------
step "Test PR with a CRITICAL bug"
BRANCH="devdigest-live-test-$(date +%s)"
BASE_SHA="$(gh api "repos/$REPO/git/ref/heads/$DEFAULT" --jq .object.sha)"
gh api "repos/$REPO/git/refs" -X POST -f ref="refs/heads/$BRANCH" -f sha="$BASE_SHA" >/dev/null
cat >"$TMP/handler.js" <<'JS'
// DevDigest live test: deliberate vulnerabilities, never merge.
const { exec } = require('child_process');

function findUser(db, req, res) {
  // SQL injection: user input concatenated into the query
  db.query("SELECT * FROM users WHERE name = '" + req.query.name + "'", (err, rows) => res.json(rows));
}

function ping(req, res) {
  // Command injection: user input passed to a shell
  exec('ping -c 1 ' + req.query.host, (err, out) => res.send(out));
}

module.exports = { findUser, ping };
JS
gh api "repos/$REPO/contents/devdigest-live-test/handler.js" -X PUT \
  -f message="DevDigest live test" -f branch="$BRANCH" -f content="$(base64 <"$TMP/handler.js" | tr -d '\n')" >/dev/null
PR_URL="$(gh pr create -R "$REPO" --head "$BRANCH" --base "$DEFAULT" --title "DevDigest live test (do not merge)" \
  --body "Opened by scripts/ci-live-test.sh. Contains deliberate vulnerabilities.")"
PR="${PR_URL##*/}"
echo "  $PR_URL"

wait_run() { # $1 = minimum attempt; prints "id status conclusion headSha attempt"
  local deadline=$(( $(date +%s) + TIMEOUT_MIN * 60 )) line
  while (( $(date +%s) < deadline )); do
    line="$(gh run list -R "$REPO" --workflow "$WORKFLOW" --branch "$BRANCH" --limit 1 \
      --json databaseId,status,conclusion,headSha,attempt \
      --jq '.[0] | select(. != null) | "\(.databaseId) \(.status) \(.conclusion) \(.headSha) \(.attempt)"' 2>/dev/null || true)"
    if [[ -n "$line" ]]; then
      read -r _id st _c _s att <<<"$line"
      if [[ "$st" == completed && "$att" -ge "$1" ]]; then echo "$line"; return 0; fi
    fi
    sleep 15
  done
  return 1
}

step "Waiting for the DevDigest job (up to $TIMEOUT_MIN min)"
if ! RUN="$(wait_run 1)"; then fail "no finished DevDigest job within $TIMEOUT_MIN minutes"; printf '%s\n' "${RESULTS[@]}"; exit 1; fi
read -r RUN_ID _ CONCLUSION HEAD_SHA ATTEMPT <<<"$RUN"
echo "  run $RUN_ID: $CONCLUSION (head ${HEAD_SHA:0:7})"

step "Checks"
if gh run download "$RUN_ID" -R "$REPO" -n "devdigest-result-$ATTEMPT" -D "$TMP/art" >/dev/null 2>&1; then
  ART="$TMP/art/devdigest-result.json"
  pass "artifact devdigest-result-$ATTEMPT uploaded"
  jq -r '.results[] | "    \(.agent): \(.status) verdict=\(.verdict) findings=\(.findings_count) cost=\(.cost_usd) \(.error // "")"' "$ART"
  [[ "$(jq -r .repository_id "$ART")" == "$REPO_ID" ]] && pass "artifact repository_id matches the repo" || fail "artifact repository_id differs from $REPO_ID"
  [[ "$(jq -r .head_sha "$ART")" == "$HEAD_SHA" ]] && pass "artifact head_sha matches the run's commit" || fail "artifact head_sha differs from the run"
  if jq -e '[.results[] | select(.status == "failed")] | length == 0' "$ART" >/dev/null; then
    pass "every agent finished"
  else
    fail "an agent failed: $(jq -r '[.results[] | select(.status=="failed") | .error] | first' "$ART")"
  fi
  if jq -e '[.results[] | select(.verdict == "request_changes")] | length > 0' "$ART" >/dev/null; then
    [[ "$CONCLUSION" == failure ]] && pass "a tripped gate (request_changes) made the check red" || fail "request_changes, but the check is $CONCLUSION"
  else
    fail "no agent tripped its gate on the planted CRITICAL bugs (check 'Fail CI on' and the agent's model)"
  fi
else
  fail "no artifact devdigest-result-$ATTEMPT on run $RUN_ID"; ART=""
fi

if [[ "$POST_AS" == none ]]; then
  skip "post mode none: nothing is posted on the PR"
else
  ENDPOINT="pulls/$PR/reviews"; [[ "$POST_AS" == pr_comment ]] && ENDPOINT="issues/$PR/comments"
  N="$(gh api "repos/$REPO/$ENDPOINT" --jq "[.[] | select(.user.login == \"$BOT\")] | length")"
  [[ "$N" -gt 0 ]] && pass "the agent's result is on the PR ($N post(s) by $BOT)" || fail "no result posted on the PR"
fi

gh run view "$RUN_ID" -R "$REPO" --log >"$TMP/log.txt" 2>/dev/null || true
KEY="$(studio_key || true)"
LEAK=0
for f in "$TMP/log.txt" ${ART:+"$ART"}; do
  if [[ -n "$KEY" ]] && grep -qF -- "$KEY" "$f"; then LEAK=1; fi
  if grep -qE 'sk-or-v1-[A-Za-z0-9]{16,}' "$f"; then LEAK=1; fi
done
if [[ $LEAK == 0 ]]; then
  [[ -n "$KEY" ]] && pass "no key in the job log or the artifact" || pass "no OpenRouter key pattern in the job log or the artifact (exact key unknown locally)"
else
  fail "an OpenRouter key appears in the job log or the artifact"
fi

if [[ $REQUIRE == 1 && "$CONCLUSION" == failure ]]; then
  sleep 5
  STATE="$(gh pr view "$PR" -R "$REPO" --json mergeStateStatus --jq .mergeStateStatus)"
  [[ "$STATE" == BLOCKED ]] && pass "merge is blocked by the required check" || fail "merge state is $STATE, expected BLOCKED"
fi

if [[ "$API" == none ]]; then
  skip "studio refresh (--api none)"
elif curl -fsS -m 60 -X POST "$API/ci/refresh" -H 'content-type: application/json' -d '{}' >"$TMP/refresh.json" 2>/dev/null; then
  curl -fsS -m 20 "$API/ci/runs" >"$TMP/runs.json"
  MATCH="$(jq --arg url "/actions/runs/$RUN_ID" '[.[] | select(.github_url != null and (.github_url | endswith($url)))]' "$TMP/runs.json")"
  if [[ "$(jq length <<<"$MATCH")" -gt 0 ]]; then
    pass "CI Runs has the run with a job link"
    jq -e --arg sha "$HEAD_SHA" --argjson pr "$PR" 'all(.head_sha == $sha and .pr_number == $pr)' <<<"$MATCH" >/dev/null \
      && pass "CI Runs links it to PR #$PR and commit ${HEAD_SHA:0:7}" || fail "CI Runs has another PR or commit for the run"
  else
    fail "CI Runs has no entry for run $RUN_ID (refresh: $(head -c 200 "$TMP/refresh.json"))"
  fi
else
  skip "studio API not reachable at $API (start ./scripts/dev.sh, then press Refresh on CI Runs)"
fi

if [[ $REUSE == 1 ]]; then
  step "Re-run: the result must be reused"
  gh run rerun "$RUN_ID" -R "$REPO" >/dev/null
  if RUN2="$(wait_run $((ATTEMPT + 1)))"; then
    read -r _ _ _ _ ATT2 <<<"$RUN2"
    if gh run download "$RUN_ID" -R "$REPO" -n "devdigest-result-$ATT2" -D "$TMP/art2" >/dev/null 2>&1; then
      jq -e '[.results[] | select(.status == "succeeded" and .cost_usd != 0)] | length == 0' "$TMP/art2/devdigest-result.json" >/dev/null \
        && pass "re-run reused every result (cost 0, no new post)" || fail "re-run called the model again"
    else
      fail "no artifact for the re-run"
    fi
  else
    fail "the re-run did not finish within $TIMEOUT_MIN minutes"
  fi
fi

if [[ $CLEANUP == 1 ]]; then
  step "Cleanup"
  gh pr close "$PR" -R "$REPO" --delete-branch >/dev/null && echo "  closed #$PR and deleted $BRANCH"
else
  echo; echo "Test PR left open: $PR_URL (rerun with --cleanup or close it by hand)"
fi

echo; echo "== Summary"; printf '%s\n' "${RESULTS[@]}"
printf '%s\n' "${RESULTS[@]}" | grep -q '^FAIL' && exit 1 || exit 0
