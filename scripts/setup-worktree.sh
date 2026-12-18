#!/usr/bin/env bash
# Prepare a fresh worktree: install the dependencies of every package from its lockfile,
# then run the module checks to record the starting state.
#
#   scripts/setup-worktree.sh [--no-check]
#
# Packages that already have node_modules are skipped. It never touches Docker, the DB or
# secrets. Exit 1 if an install or a check fails.
set -uo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check=1
case "${1:-}" in "") ;; --no-check) check=0 ;; *) echo "usage: scripts/setup-worktree.sh [--no-check]" >&2; exit 2 ;; esac
logs="${TMPDIR:-/tmp}"; logs="${logs%/}/devdigest-check"
mkdir -p "$logs"

failed=0
for module in server client reviewer-core mcp e2e; do
  if [[ -d "$repo/$module/node_modules" ]]; then echo "– $module install skipped: node_modules exists"; continue; fi
  log="$logs/$module-install.log"
  case "$module" in
    server|client) cmd=(pnpm install --frozen-lockfile) ;;
    *)             cmd=(npm ci) ;;
  esac
  if (cd "$repo/$module" && "${cmd[@]}") >"$log" 2>&1; then echo "✓ $module install"
  else failed=1; echo "✗ $module install · full log: $log"; tail -n 15 "$log" | sed 's/^/  /'; fi
done
[[ $failed -eq 0 && $check -eq 1 ]] || exit $failed

for module in server client reviewer-core mcp e2e; do
  "$repo/scripts/check.sh" "$module" full || failed=1
done
exit $failed
