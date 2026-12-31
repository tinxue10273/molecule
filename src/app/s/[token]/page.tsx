import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { Logo } from "@/components/Logo";
import { SharePreview } from "@/components/share/SharePreview";
import { getPublicProjectByToken } from "@/lib/projects";

export const dynamic = "force-dynamic";

const getPublishedByToken = cache(getPublicProjectByToken);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const published = await getPublishedByToken(token);
  if (!published) {
    return {
      title: "分享链接不存在",
      robots: { index: false, follow: false },
    };
  }
  const description = published.tagline || "由 Molecule 生成的应用";
  return {
    title: published.title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title: published.title,
      description,
      type: "website",
      siteName: "Molecule",
    },
    twitter: {
      card: "summary",
      title: published.title,
      description,
    },
  };
}

export default async function SharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const published = await getPublishedByToken(token);
  if (!published) notFound();

  const idea = `做一个类似「${published.title}」的应用${
    published.tagline ? `：${published.tagline}` : ""
  }`;
  const href = `/?idea=${encodeURIComponent(idea.slice(0, 500))}`;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ink/[0.08] bg-paper px-3 sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className="hidden h-5 w-px bg-ink/10 sm:block" />
          <div className="hidden min-w-0 sm:block">
            <p className="truncate text-[13px] font-semibold tracking-[-0.01em]">
              {published.title}
            </p>
            <p className="truncate text-[10px] text-muted">
              {published.tagline || "由 Molecule 生成的应用"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {published.sharedWrites ? (
            <span className="hidden items-center gap-1.5 rounded-full border border-accent/20 bg-accent/[0.06] px-3 py-1.5 text-[10px] text-accent sm:inline-flex">
              共享数据可编辑
            </span>
          ) : null}
          <span className="hidden items-center gap-1.5 rounded-full border border-ink/[0.10] bg-surface/70 px-3 py-1.5 text-[10px] text-muted sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-lime" />
            由 Molecule 发布
          </span>
          <Link
            href={href}
            className="group inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[12px] font-medium text-paper transition hover:bg-accent"
          >
            用这个想法开始
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
        </div>
      </header>

      <SharePreview
        token={published.shareToken}
        title={published.title}
        allowWrites={published.sharedWrites}
      />
    </div>
  );
}
