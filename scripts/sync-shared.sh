#!/usr/bin/env bash
# Copy files of @devdigest/shared that must be identical from the server copy to the client copy.
#   scripts/sync-shared.sh [--check] contracts/eval-ci.ts [...]
# --check only compares; exit 1 on a difference.
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check=0; [[ "${1:-}" == --check ]] && { check=1; shift; }
[[ $# -gt 0 ]] || { echo "usage: scripts/sync-shared.sh [--check] <path in shared> ..." >&2; exit 2; }
for f in "$@"; do
  src="$repo/server/src/vendor/shared/$f"; dst="$repo/client/src/vendor/shared/$f"
  if [[ $check -eq 0 ]]; then cp "$src" "$dst"; fi
  if cmp -s "$src" "$dst"; then echo "✓ $f in sync"; else echo "✗ $f differs"; exit 1; fi
done
