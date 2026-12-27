import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = {
  title: "页面不存在",
};

export default function NotFound() {
  return (
    <div className="hero-surface relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-5 py-16 text-center">
      <div
        aria-hidden="true"
        className="dot-grid dot-grid-fade pointer-events-none absolute inset-0 opacity-50"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 top-16 h-80 w-80 rounded-full border border-ink/[0.07]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-10 h-64 w-64 rounded-full border border-lime/40"
      />

      <div className="relative">
        <Logo className="justify-center" />
        <div className="mt-10 font-mono text-[10px] uppercase tracking-[0.22em] text-muted">
          ERROR / 404
        </div>
        <h1 className="mt-2 font-display text-[92px] leading-none tracking-[-0.02em] text-ink sm:text-[124px]">
          404
        </h1>
        <p className="mx-auto mt-4 max-w-sm text-[13.5px] leading-7 text-muted">
          这个页面不存在。可能项目已经离开，或者这个浏览器没有访问权限。
        </p>
        <Link
          href="/"
          className="group mt-7 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-medium text-paper transition hover:bg-accent"
        >
          回到 Molecule
          <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      </div>
    </div>
  );
}
