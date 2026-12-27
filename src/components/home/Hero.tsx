import { Check } from "lucide-react";
import { HomeComposer } from "@/components/home/HomeComposer";

const TRUST_ITEMS = ["无需注册", "自动保存", "继续对话迭代", "可发布分享"];

export function Hero({
  initialIdea,
  maxChars,
}: {
  initialIdea: string;
  maxChars: number;
}) {
  return (
    <section className="hero-surface relative overflow-hidden border-b border-ink/[0.08]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="dot-grid dot-grid-fade absolute inset-0 opacity-50" />
        <div className="absolute -right-24 top-16 h-80 w-80 rounded-full border border-ink/[0.07]" />
        <div className="absolute -right-4 top-36 h-44 w-44 rounded-full border border-accent/25" />
        <div className="absolute -left-28 top-[56%] h-72 w-72 rounded-full border border-lime/40" />
        <div className="absolute left-1/2 top-[-180px] h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-paper/60 blur-3xl" />
      </div>

      <div className="relative mx-auto w-full max-w-[1120px] px-5 pb-16 pt-14 sm:px-8 sm:pb-20 sm:pt-20 lg:pb-24 lg:pt-24">
        <div className="mx-auto max-w-[900px] text-center">
          <div
            className="anim-rise inline-flex items-center gap-2 rounded-full border border-ink/[0.10] bg-surface/65 px-3 py-1.5 text-[11.5px] text-ink/65 backdrop-blur"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
            </span>
            免注册的 AI 应用工作室
            <span className="text-ink/20">/</span>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-faint">
              beta
            </span>
          </div>

          <h1
            className="anim-rise mt-6 text-balance text-[38px] font-semibold leading-[1.14] tracking-[-0.035em] text-ink sm:text-6xl sm:leading-[1.06] lg:text-[72px]"
            style={{ animationDelay: "60ms" }}
          >
            把一个想法，
            <br />
            <span className="whitespace-nowrap">
              变成
              <span className="relative inline-block">
                能用的应用
                <svg
                  className="absolute -bottom-1.5 left-0 h-3 w-full text-accent sm:-bottom-2"
                  viewBox="0 0 320 12"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4 8.5C65 2.6 220 2.2 316 6.8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              。
            </span>
          </h1>

          <p
            className="anim-rise mx-auto mt-7 max-w-[640px] text-pretty text-[15px] leading-7 text-muted sm:text-[16.5px] sm:leading-8"
            style={{ animationDelay: "120ms" }}
          >
            从一句话开始，Molecule 的智能体会拆解需求、规划功能、写出一个可以直接操作的应用。
            生成后还能继续对话修改，满意就一键发布。
          </p>
        </div>

        <div
          id="compose"
          className="anim-rise mx-auto mt-9 w-full max-w-[760px] scroll-mt-28"
          style={{ animationDelay: "180ms" }}
        >
          <HomeComposer initialIdea={initialIdea} maxChars={maxChars} />
        </div>

        <div
          className="anim-fade mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11.5px] text-muted"
          style={{ animationDelay: "260ms" }}
        >
          {TRUST_ITEMS.map((item) => (
            <span key={item} className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2.4} />
              {item}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
