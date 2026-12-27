import { ArrowUpRight } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { Logo } from "@/components/Logo";

export function SiteHeader({ hasProjects }: { hasProjects: boolean }) {
  const repoUrl = process.env.NEXT_PUBLIC_REPO_URL?.trim();

  return (
    <header
      id="top"
      className="sticky top-0 z-40 border-b border-ink/[0.08] bg-paper/80 backdrop-blur-xl"
    >
      <div className="mx-auto flex h-16 w-full max-w-[1180px] items-center justify-between gap-4 px-5 sm:px-8">
        <Logo />

        <nav className="hidden items-center gap-7 text-[13px] text-ink/65 md:flex">
          {hasProjects ? (
            <a href="#projects" className="transition hover:text-ink">
              你的项目
            </a>
          ) : null}
          <a href="#how" className="transition hover:text-ink">
            如何工作
          </a>
          {repoUrl ? (
            <a
              href={repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 transition hover:text-ink"
            >
              <GithubIcon className="h-4 w-4" />
              GitHub
            </a>
          ) : null}
        </nav>

        <div className="flex items-center gap-2.5">
          {repoUrl ? (
            <a
              href={repoUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="在 GitHub 查看源码"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/[0.06] hover:text-ink md:hidden"
            >
              <GithubIcon className="h-4 w-4" />
            </a>
          ) : null}
          <a
            href="#compose"
            className="group inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-paper transition hover:bg-accent"
          >
            开始构建
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </a>
        </div>
      </div>
    </header>
  );
}
