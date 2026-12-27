"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Dices, Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { PROMPT_TEMPLATES, pickRandomTemplate } from "@/lib/templates";

const KEYCAP =
  "rounded-[5px] border border-ink/[0.12] bg-paper px-1.5 py-0.5 font-mono text-[9px] text-muted";

export function HomeComposer({
  initialIdea = "",
  maxChars,
}: {
  initialIdea?: string;
  maxChars: number;
}) {
  const router = useRouter();
  const [prompt, setPrompt] = useState(initialIdea);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [prompt]);

  async function submit() {
    if (inFlightRef.current || submitting) return;
    const value = prompt.trim();
    if (value.length < 2) {
      setError("再多描述一点你的想法。");
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: value }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | { project?: { id?: string }; error?: string }
        | null;
      if (!response.ok || !data?.project?.id) {
        setError(data?.error ?? "创建项目失败，请稍后再试。");
        inFlightRef.current = false;
        setSubmitting(false);
        return;
      }
      router.push(`/p/${data.project.id}?autostart=1`);
    } catch {
      setError("网络出了点问题，请稍后再试。");
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  function choose(next: string) {
    setPrompt(next);
    setError(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  const canSubmit = !submitting && prompt.trim().length >= 2;

  return (
    <div>
      <div
        className={cn(
          "rounded-[30px] border bg-surface/95 p-3 shadow-float backdrop-blur-sm transition duration-300 focus-within:ring-4 focus-within:ring-accent/[0.06]",
          error
            ? "border-accent/45"
            : "border-ink/[0.10] focus-within:border-accent/45",
        )}
      >
        <div className="flex items-center justify-between gap-3 px-2 pt-1 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-muted">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            描述你的想法
          </span>
          <span className="hidden items-center gap-1 text-faint sm:flex">
            <kbd className={KEYCAP}>⌘</kbd>
            <span>/</span>
            <kbd className={KEYCAP}>Ctrl</kbd>
            <span>+</span>
            <kbd className={KEYCAP}>↵</kbd>
          </span>
        </div>

        <textarea
          ref={textareaRef}
          value={prompt}
          onChange={(event) => {
            setPrompt(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit();
            }
          }}
          maxLength={maxChars}
          rows={3}
          disabled={submitting}
          aria-label="描述你想构建的应用"
          placeholder="比如：一个帮我记录每日咖啡因摄入的应用，能添加饮品、查看今日总量，喝多了提醒我…"
          className="mt-2 block max-h-[260px] min-h-[104px] w-full resize-none bg-transparent px-2 py-2 text-[15px] leading-7 text-ink outline-none placeholder:text-faint focus-visible:outline-none disabled:opacity-60 sm:text-[16px]"
        />

        <div className="flex items-center justify-between gap-3 px-1 pb-1 pt-1">
          <button
            type="button"
            onClick={() => choose(pickRandomTemplate(prompt).prompt)}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-[12px] text-muted transition hover:bg-ink/[0.05] hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            <Dices className="h-3.5 w-3.5" />
            随机灵感
          </button>

          <div className="flex items-center gap-3">
            {prompt.length > maxChars * 0.85 ? (
              <span className="font-mono text-[10px] text-faint">
                {prompt.length}/{maxChars}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSubmit}
              className="group inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[13px] font-medium text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-35"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在创建…
                </>
              ) : (
                <>
                  开始构建
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-auto mt-3 w-fit rounded-full border border-accent/20 bg-accent/[0.08] px-3.5 py-1.5 text-[12px] text-[#8f2d18]"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.2em] text-faint">
          灵感
        </span>
        {PROMPT_TEMPLATES.slice(0, 6).map((template) => (
          <button
            key={template.id}
            type="button"
            disabled={submitting}
            onClick={() => choose(template.prompt)}
            className="rounded-full border border-ink/[0.10] bg-surface/65 px-3 py-1.5 text-[12px] text-ink/65 backdrop-blur-sm transition hover:border-ink/25 hover:bg-surface hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            {template.label}
          </button>
        ))}
      </div>
    </div>
  );
}
