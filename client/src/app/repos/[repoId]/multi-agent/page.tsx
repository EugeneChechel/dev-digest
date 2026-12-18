import { ConfigureRunView } from "./_components/ConfigureRunView";

/* Route: /repos/:repoId/multi-agent?pr=<number> (Configure run). Thin entry — the view owns the
   shell, data hooks and states; the chosen PR lives in the URL. */
export default async function ConfigureRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ repoId: string }>;
  searchParams: Promise<{ pr?: string }>;
}) {
  const { repoId } = await params;
  const { pr } = await searchParams;
  return <ConfigureRunView repoId={repoId} prParam={pr ?? null} />;
}
