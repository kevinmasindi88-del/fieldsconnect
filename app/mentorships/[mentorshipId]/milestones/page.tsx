import { MentorshipWorkspace } from "@/components/mentorship/MentorshipWorkspace";

export default async function MilestonesPage({ params }: { params: Promise<{ mentorshipId: string }> }) {
  const { mentorshipId } = await params;
  return (
    <main className="min-h-screen">
      <MentorshipWorkspace mentorshipId={mentorshipId} view="milestones" />
    </main>
  );
}
