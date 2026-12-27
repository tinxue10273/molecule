"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileCode2, Plus } from "lucide-react";
import { formatShortDate } from "@/lib/format";
import { IFRAME_SANDBOX } from "@/lib/sandbox";
import type { ProjectSummary } from "@/lib/types";

export function ProjectsRail({
  initialProjects,
}: {
  initialProjects: ProjectSummary[];
}) {
  const [projects, setProjects] = useState(initialProjects);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const response = await fetch("/api/projects", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { projects?: ProjectSummary[] };
        if (active && Array.isArray(data.projects)) setProjects(data.projects);
      } catch {
        // Keep the server-rendered list when the refresh fails.
      }
    }

    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  if (projects.length === 0) return null;

  const featured = projects.slice(0, 6);
  const rest = projects.slice(6);

  return (
    <section
      id="projects"
      className="relative mx-auto w-full max-w-[1180px] px-5 pt-16 sm:px-8 sm:pt-20"
    >
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted">
            YOUR WORKSPACE
          </div>
          <h2 className="mt-2 text-[28px] font-semibold tracking-[-0.03em] sm:text-[34px]">
            你的项目
          </h2>
          <p className="mt-2 text-[13px] text-muted">
            共 {projects.length} 个想法，点开继续迭代。
          </p>
        </div>
        <Link
          href="#compose"
          className="hidden items-center gap-1.5 rounded-full border border-ink/[0.15] bg-surface/70 px-4 py-2 text-[12px] text-ink/75 transition hover:border-ink/30 hover:text-ink sm:inline-flex"
        >
          <Plus className="h-3.5 w-3.5" />
          新建项目
        </Link>
      </div>

      <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {featured.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>

      {rest.length > 0 ? (
        <div className="mt-6 overflow-hidden rounded-2xl border border-ink/[0.08] bg-surface/60">
          {rest.map((project, index) => (
            <Link
              key={project.id}
              href={`/p/${project.id}`}
              className="flex items-center gap-4 border-t border-ink/[0.06] px-4 py-3 transition first:border-t-0 hover:bg-surface"
            >
              <span className="font-mono text-[10px] text-faint">
                {String(index + 7).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                {project.title}
              </span>
              <span className="hidden font-mono text-[10px] text-faint sm:block">
                v{project.versionCount}
              </span>
              <span className="font-mono text-[10px] text-faint">
                {formatShortDate(project.updatedAt)}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-ink/30" />
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  return (
    <Link
      href={`/p/${project.id}`}
      className="group relative flex flex-col overflow-hidden rounded-[20px] border border-ink/[0.10] bg-surface shadow-card transition duration-300 hover:-translate-y-1 hover:border-ink/20 hover:shadow-float"
    >
      <div className="flex items-center gap-1.5 border-b border-ink/[0.07] px-3.5 py-2.5">
        <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
        <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
        <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
        <span className="ml-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
          preview
        </span>
        {project.publishedVersionId ? (
          <span className="ml-auto rounded-full bg-lime/30 px-2 py-0.5 text-[9px] font-medium text-lime-ink">
            已发布
          </span>
        ) : (
          <span className="ml-auto font-mono text-[9px] text-faint/80">
            v{project.versionCount}
          </span>
        )}
      </div>

      <div className="relative aspect-[16/10] overflow-hidden bg-paper">
        {project.versionCount > 0 ? (
          <iframe
            src={`/api/preview/${project.id}?thumb=1`}
            title=""
            aria-hidden="true"
            tabIndex={-1}
            loading="lazy"
            sandbox={IFRAME_SANDBOX}
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full border-0 bg-white"
          />
        ) : (
          <div className="dot-grid flex h-full items-center justify-center bg-paper">
            <div className="text-center">
              <FileCode2 className="mx-auto h-5 w-5 text-ink/25" />
              <p className="mt-2 text-[11px] text-muted">还没开始构建</p>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/10 via-transparent to-transparent opacity-0 transition group-hover:opacity-100" />
      </div>

      <div className="flex items-start justify-between gap-3 px-4 pb-4 pt-3.5">
        <div className="min-w-0">
          <h3 className="truncate text-[14px] font-semibold tracking-[-0.01em]">
            {project.title}
          </h3>
          <p className="mt-1 truncate text-[12px] text-muted">
            {project.tagline || "还没有生成描述"}
          </p>
          <div className="mt-2.5 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
            <span>v{project.versionCount}</span>
            <span className="h-1 w-1 rounded-full bg-faint/50" />
            <span>{formatShortDate(project.updatedAt)}</span>
          </div>
        </div>
        <span className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/[0.10] text-ink/45 transition group-hover:border-ink group-hover:bg-ink group-hover:text-paper">
          <ArrowUpRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
  );
}
