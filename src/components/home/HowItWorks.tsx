import { ArrowUpRight, Sparkles } from "lucide-react";

export function HowItWorks() {
  return (
    <section
      id="how"
      className="relative mx-auto w-full max-w-[1180px] px-5 pb-20 pt-16 sm:px-8 sm:pb-28 sm:pt-24"
    >
      <div className="max-w-[720px]">
        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted">
          HOW IT WORKS
        </div>
        <h2 className="mt-3 text-balance text-[30px] font-semibold leading-[1.16] tracking-[-0.03em] sm:text-[40px]">
          不是“生成一个页面”，
          <br className="hidden sm:block" />
          而是完成一次产品构建。
        </h2>
        <p className="mt-4 max-w-[600px] text-[14.5px] leading-7 text-muted">
          智能体会先理解你要解决的问题，再拆成可落地的功能，最后写出真实可操作的应用。
          你只需要专注于想法本身。
        </p>
      </div>

      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        <article className="relative flex flex-col overflow-hidden rounded-[24px] border border-ink/[0.10] bg-surface p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
              01 / Describe
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          </div>

          <div className="mt-5 flex min-h-[190px] flex-col justify-between rounded-2xl border border-ink/[0.08] bg-paper/80 p-4">
            <div>
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted">
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                描述你的想法
              </div>
              <p className="mt-3 text-[13px] leading-6 text-ink/80">
                做一个记录每日咖啡因摄入的应用，能添加饮品、查看今日总量，喝多了提醒我。
              </p>
            </div>
            <div className="mt-4 flex justify-end">
              <span className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1.5 text-[11px] text-paper">
                开始构建
                <ArrowUpRight className="h-3 w-3" />
              </span>
            </div>
          </div>

          <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.01em]">
            用一句话说清楚
          </h3>
          <p className="mt-2 text-[13.5px] leading-6 text-muted">
            用一两句话描述你想解决的问题。越具体，生成的应用越贴近你的预期。
          </p>
        </article>

        <article className="relative flex flex-col overflow-hidden rounded-[24px] border border-ink bg-ink p-5 text-paper shadow-card">
          <div className="dot-grid-dark pointer-events-none absolute inset-0 opacity-25" />
          <div className="relative flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper/45">
              02 / Build
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-lime" />
          </div>

          <div className="relative mt-5 flex min-h-[190px] flex-col rounded-2xl border border-paper/10 bg-canvas-card/80 p-4 font-mono text-[11px]">
            <div className="space-y-2.5">
              <StepLine label="理解需求并规划功能" state="done" />
              <StepLine label="编写界面、交互与数据" state="done" />
              <StepLine label="校验并准备实时预览" state="running" />
            </div>
            <div className="mt-auto rounded-lg border border-paper/10 bg-black/20 p-3 text-[10.5px] leading-5 text-paper/40">
              <span className="text-lime/80">const</span> app ={" "}
              <span className="text-accent-soft">await</span> build(idea)
            </div>
          </div>

          <h3 className="relative mt-6 text-[17px] font-semibold tracking-[-0.01em] text-paper">
            拆解需求，然后写出来
          </h3>
          <p className="relative mt-2 text-[13.5px] leading-6 text-paper/55">
            智能体把需求拆成清晰的产品规格，再写出完整的界面、交互和本地数据逻辑。
          </p>
        </article>

        <article className="relative flex flex-col overflow-hidden rounded-[24px] border border-ink/[0.10] bg-surface p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
              03 / Ship
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-lime" />
          </div>

          <div className="mt-5 flex min-h-[190px] flex-col overflow-hidden rounded-2xl border border-ink/[0.08] bg-paper">
            <div className="flex items-center gap-1.5 border-b border-ink/[0.07] px-3 py-2.5">
              <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
              <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
              <span className="h-1.5 w-1.5 rounded-full bg-ink/15" />
              <span className="ml-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
                preview
              </span>
              <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-lime/30 px-2 py-0.5 text-[9px] text-lime-ink">
                已发布
              </span>
            </div>
            <div className="flex-1 p-4">
              <div className="h-2.5 w-24 rounded-full bg-ink/80" />
              <div className="mt-2 h-1.5 w-32 rounded-full bg-ink/15" />
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="h-16 rounded-lg bg-accent/80" />
                <div className="h-16 rounded-lg bg-lime/70" />
                <div className="h-16 rounded-lg bg-ink/[0.08]" />
              </div>
              <div className="mt-3 flex gap-2">
                <div className="h-1.5 w-1/2 rounded-full bg-ink/10" />
                <div className="h-1.5 w-1/4 rounded-full bg-ink/10" />
              </div>
            </div>
          </div>

          <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.01em]">
            预览、迭代、再发布
          </h3>
          <p className="mt-2 text-[13.5px] leading-6 text-muted">
            在浏览器里直接试用，继续对话修改。满意后一键发布分享，或导出 HTML。
          </p>
        </article>
      </div>
    </section>
  );
}

function StepLine({
  label,
  state,
}: {
  label: string;
  state: "done" | "running";
}) {
  return (
    <div className="flex items-center gap-2.5">
      {state === "done" ? (
        <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-lime/20 text-[9px] text-lime">
          ✓
        </span>
      ) : (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border border-lime/30 border-t-lime" />
      )}
      <span className={state === "done" ? "text-paper/75" : "text-paper/45"}>
        {label}
      </span>
    </div>
  );
}
