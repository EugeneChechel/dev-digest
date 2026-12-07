/**
 * The unified-diff parser lives in the review engine (`reviewer-core/src/diff/parse.ts`)
 * so the studio's grounding and the local cross-vendor review script
 * (`scripts/cross-review.sh`) share one implementation. Re-exported here so
 * adapter-layer callers keep their import path.
 */
export { parseUnifiedDiff } from '@devdigest/reviewer-core';
