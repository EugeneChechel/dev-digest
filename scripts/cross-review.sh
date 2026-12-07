#!/usr/bin/env bash
# Cross-vendor review (XR): reviewer-core on a local git diff with non-Claude
# models via OpenRouter. Thin wrapper: runs scripts/cross-review.ts with tsx and
# reviewer-core's tsconfig (path aliases for @devdigest/shared and zod).
#
#   scripts/cross-review.sh --base <ref> --out <path-prefix> [--head <ref>] [--model <id> ...] [--dry-run]
#   scripts/cross-review.sh --help
#
# Exit 0 = ok | partial | skipped (findings never fail it), 1 = runtime error, 2 = usage error.
# Missing reviewer-core deps → prints "skipped" and exits 0 without writing a report.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo"
tsx="reviewer-core/node_modules/.bin/tsx"
if [[ ! -x "$tsx" ]]; then
  echo "cross-review: skipped — reviewer-core deps missing (cd reviewer-core && npm ci)"
  exit 0
fi
exec "$tsx" --tsconfig reviewer-core/tsconfig.json scripts/cross-review.ts "$@"
