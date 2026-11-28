import { MentorshipWorkspace } from "@/components/mentorship/MentorshipWorkspace";

type ActionPointsPageProps = {
  params: Promise<{ mentorshipId: string }>;
  searchParams: Promise<{ filter?: string | string[] }>;
};

export default async function ActionPointsPage({ params, searchParams }: ActionPointsPageProps) {
  const { mentorshipId } = await params;
  const { filter } = await searchParams;
  const actionFilter = filter === "awaiting-review" || filter === "finished" ? filter : "all";
  return (
    <main className="min-h-screen">
      <MentorshipWorkspace key={`${mentorshipId}:${actionFilter}`} mentorshipId={mentorshipId} view="action-points" actionFilter={actionFilter} />
    </main>
  );
}
