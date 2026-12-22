import { MultiAgentRunView } from "./_components/MultiAgentRunView";

/* Route: /repos/:repoId/multi-agent/:runId (Multi-Agent Review result). Thin entry — the view owns
   the shell, data hooks, states and the URL state (?view=&agent=&trace=). Keyed by the run id so
   another run starts with its own URL state (SPEC-24 AC-29). */
export default async function MultiAgentRunPage({
  params,
}: {
  params: Promise<{ repoId: string; runId: string }>;
}) {
  const { repoId, runId } = await params;
  return <MultiAgentRunView key={runId} repoId={repoId} runId={runId} />;
}
