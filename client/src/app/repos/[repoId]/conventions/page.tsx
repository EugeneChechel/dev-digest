import { ConventionsView } from "./_components/ConventionsView";

/* Route: /repos/:repoId/conventions (Conventions Extractor). Thin entry — the view owns the
   shell, data hooks, states, cards and the Create skill modal (colocated under _components). */
export default async function ConventionsPage({
  params,
}: {
  params: Promise<{ repoId: string }>;
}) {
  const { repoId } = await params;
  return <ConventionsView repoId={repoId} />;
}
