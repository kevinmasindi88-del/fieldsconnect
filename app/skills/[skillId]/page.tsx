import { SkillPortfolio } from "@/components/skills/SkillPortfolio";
export default async function SkillPortfolioPage({params, searchParams}: {params: Promise<{skillId: string}>; searchParams: Promise<{from?: string | string[]}>}) {
  const {skillId} = await params;
  const {from} = await searchParams;
  return <main className="min-h-screen"><SkillPortfolio key={skillId} skillId={skillId} fromProfile={from === "profile"}/></main>;
}
