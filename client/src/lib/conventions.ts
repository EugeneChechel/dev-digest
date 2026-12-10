/**
 * Client-local copy of the convention limits.
 *
 * The source of truth is `CONVENTION_RULE_MAX` / `SKILL_SLUG_RE` in `@devdigest/shared`
 * (enforced by the server's Zod schemas). The client may import only TYPES from the
 * vendored shared package (a runtime import breaks `pnpm build`, see `skill-limits.ts`).
 * Keep these in sync with the shared contract.
 */
export const CONVENTION_RULE_MAX = 500;
/** Skill name made of lowercase words joined by single hyphens. */
export const SKILL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
