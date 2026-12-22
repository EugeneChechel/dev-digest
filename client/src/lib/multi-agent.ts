/* multi-agent.ts — constants of Multi-Agent Review shared by the Configure run page and the
   result page. Mirrors the server limit (RunRequest.agentIds max); @devdigest/shared is
   imported as a type only in the client, so the runtime value lives here. */

/** Most agents one multi-agent run may start. */
export const MAX_AGENTS_PER_RUN = 10;
