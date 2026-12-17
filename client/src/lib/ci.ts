/* ci.ts — runtime constants and small helpers for Export to CI (M6-export-to-ci).
   Mirrors the shared enums at runtime: the client may only `import type` from @devdigest/shared. */
import type { CiFailOn, CiPostAs, CiTrigger } from "@devdigest/shared";

/** Triggers offered in the wizard, in display order. */
export const CI_TRIGGERS: readonly CiTrigger[] = ["opened", "synchronize", "reopened"];

/** Triggers that are on by default. */
export const CI_DEFAULT_TRIGGERS: readonly CiTrigger[] = ["opened", "synchronize"];

/** "Post results as" options, in display order (the first is the default). */
export const CI_POST_AS: readonly CiPostAs[] = ["github_review", "pr_comment", "none"];

/** CI gate policy options — when a CI review fails the check (labels i18n'd). */
export const CI_FAIL_ON_VALUES: readonly CiFailOn[] = ["never", "critical", "warning", "any"];

/** The secret the workflow reads; the user adds it to the repo's Actions secrets. */
export const CI_SECRET_NAME = "OPENROUTER_API_KEY";

/** Longest edited workflow the API accepts, in characters. */
export const CI_WORKFLOW_MAX_LENGTH = 102_400;

/** Provider the CI runner supports. */
export const CI_PROVIDER = "openrouter";

const GITHUB_PREFIX = "https://github.com/";

/** True only for https://github.com/ URLs — the only links we render from CI data. */
export function isGithubUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith(GITHUB_PREFIX);
}

/** Saves a blob through a temporary link (browser download). */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
