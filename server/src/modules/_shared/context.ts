import type { FastifyRequest } from 'fastify';
import type { Container } from '../../platform/container.js';

export interface RequestContext {
  workspaceId: string;
  userId: string;
}

/**
 * Resolve the tenancy context for a request via the AuthProvider. In MVP
 * (LocalNoAuthProvider) this always returns the default workspace + system user.
 * Every module uses this so workspace scoping is never forgotten.
 */
export async function getContext(
  container: Container,
  req: FastifyRequest,
): Promise<RequestContext> {
  const [user, workspace] = await Promise.all([
    container.auth.currentUser(req),
    container.auth.currentWorkspace(req),
  ]);
  return { workspaceId: workspace.id, userId: user.id };
}

/**
 * Rate-limit key per workspace (`ws:<id>`), for route-level `@fastify/rate-limit`
 * so a cap counts a workspace, not an IP.
 */
export function workspaceRateLimitKey(container: Container): (req: FastifyRequest) => Promise<string> {
  return async (req) => `ws:${(await getContext(container, req)).workspaceId}`;
}
