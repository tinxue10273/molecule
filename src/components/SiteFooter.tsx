import { ArrowUpRight } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { Logo } from "@/components/Logo";

export function SiteFooter() {
  const repoUrl = process.env.NEXT_PUBLIC_REPO_URL?.trim();

  return (
    <footer className="relative isolate overflow-hidden bg-ink text-paper">
      <div className="dot-grid-dark pointer-events-none absolute inset-0 opacity-40" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 right-0 select-none overflow-hidden font-display text-[170px] leading-none text-paper/[0.055] sm:text-[240px]"
      >
        Molecule
      </div>

      <div className="relative mx-auto w-full max-w-[1180px] px-5 py-14 sm:px-8 sm:py-16">
        <div className="flex flex-col gap-10 md:flex-row md:items-end md:justify-between">
          <div>
            <Logo tone="light" />
            <p className="mt-5 max-w-md text-[14px] leading-7 text-paper/60">
              从一句话开始，把想法变成能用的应用。继续迭代、实时预览、一键发布——整个流程都在浏览器里完成。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {repoUrl ? (
              <a
                href={repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-paper/20 px-4 py-2.5 text-[13px] text-paper/80 transition hover:border-paper/50 hover:text-paper"
              >
                <GithubIcon className="h-4 w-4" />
                GitHub 源码
              </a>
            ) : null}
            <a
              href="#compose"
              className="group inline-flex items-center gap-2 rounded-full bg-paper px-5 py-2.5 text-[13px] font-medium text-ink transition hover:bg-lime"
            >
              开始构建
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-paper/10 pt-6 text-[11px] leading-5 text-paper/40 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Molecule</span>
          <span>独立笔试作品 · 灵感来自 Atoms，与 Atoms / DeepWisdom 无关联。</span>
        </div>
      </div>
    </footer>
  );
}
