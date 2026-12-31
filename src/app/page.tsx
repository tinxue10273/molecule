import { Hero } from "@/components/home/Hero";
import { HowItWorks } from "@/components/home/HowItWorks";
import { ProjectsRail } from "@/components/home/ProjectsRail";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { warmBackendSandbox } from "@/lib/backend-sandbox";
import { listProjects } from "@/lib/projects";
import { readVisitorId } from "@/lib/session";
import type { ProjectSummary } from "@/lib/types";
import { MAX_PROMPT_CHARS } from "@/lib/validation";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  warmBackendSandbox();
  const query = await searchParams;
  const rawIdea = Array.isArray(query.idea) ? query.idea[0] : query.idea;
  const initialIdea =
    typeof rawIdea === "string" ? rawIdea.slice(0, MAX_PROMPT_CHARS) : "";

  let projects: ProjectSummary[] = [];
  try {
    const visitorId = await readVisitorId();
    if (visitorId) {
      projects = await listProjects(visitorId);
    }
  } catch (error) {
    console.error("[home:projects]", error);
  }

  return (
    <div className="relative flex min-h-dvh flex-col">
      <SiteHeader hasProjects={projects.length > 0} />
      <main className="flex-1">
        <Hero initialIdea={initialIdea} maxChars={MAX_PROMPT_CHARS} />
        <ProjectsRail initialProjects={projects} />
        <HowItWorks />
      </main>
      <SiteFooter />
    </div>
  );
}
