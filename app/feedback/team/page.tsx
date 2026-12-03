import { FcTeamWorkflow } from "@/components/feedback/FcTeamWorkflow";

export default async function FcTeamPage({ searchParams }: { searchParams: Promise<{ news?: string | string[] }> }) {
  const { news } = await searchParams;
  const targetNewsId = typeof news === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(news) ? news : undefined;
  return (
    <main className="min-h-screen">
      <FcTeamWorkflow targetNewsId={targetNewsId} />
    </main>
  );
}