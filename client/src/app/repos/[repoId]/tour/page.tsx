import { OnboardingTourView } from "./_components/OnboardingTourView";

/* Route: /repos/:repoId/tour (Onboarding Tour). Thin entry — the view owns the shell,
   data hooks, states and sections (colocated under _components/OnboardingTourView). */
export default async function OnboardingTourPage({
  params,
}: {
  params: Promise<{ repoId: string }>;
}) {
  const { repoId } = await params;
  return <OnboardingTourView repoId={repoId} />;
}
