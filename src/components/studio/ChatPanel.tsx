"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Check,
  History,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format";
import type { VersionSummary } from "@/lib/types";
import type { LiveGeneration, StepName, StepStatus } from "./types";

const STEP_ORDER: StepName[] = ["plan", "code", "validate", "sandbox"];

const STEP_LABELS: Record<StepName, string> = {
  plan: "理解需求 · 规划功能",
  code: "编写界面与交互",
  validate: "校验并准备预览",
  sandbox: "服务端沙箱执行",
};

const FOLLOW_UPS = ["换一个视觉风格", "加上搜索和筛选", "优化手机端体验"];

export type ChatPanelProps = {
  className?: string;
  versions: VersionSummary[];
  live: LiveGeneration | null;
  busy: boolean;
  viewingHistory: boolean;
  displayedVersionId: string | null;
  displayedVersionNumber: number | null;
  currentVersionId: string | null;
  initialDraft: string;
  maxPromptChars: number;
  restoringId: string | null;
  restoreError?: string | null;
  onSend: (prompt: string) => void | Promise<void>;
  onStop: () => void;
  onRestore: (versionId: string) => void | Promise<void>;
};

export function ChatPanel({
  className,
  versions,
  live,
  busy,
  viewingHistory,
  displayedVersionId,
  displayedVersionNumber,
  currentVersionId,
  initialDraft,
  maxPromptChars,
  restoringId,
  restoreError,
  onSend,
  onStop,
  onRestore,
}: ChatPanelProps) {
  const [draft, setDraft] = useState(initialDraft);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);

  const canSend = !busy && !viewingHistory && draft.trim().length >= 2;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !nearBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [
    versions.length,
    live?.status,
    live?.steps.plan,
    live?.steps.code,
    live?.steps.validate,
    live?.plan?.title,
  ]);

  function submitDraft() {
    if (!canSend) return;
    const value = draft.trim();
    if (value.length < 2) return;
    setDraft("");
    void Promise.resolve(onSend(value));
  }

  const latestVersionId =
    versions.length > 0 ? versions[versions.length - 1].id : null;
  const suggestionsVisible =
    !busy &&
    !viewingHistory &&
    !live &&
    currentVersionId !== null &&
    currentVersionId === latestVersionId;

  return (
    <div
      className={cn(
        "min-h-0 flex-col border-r border-ink/[0.08] bg-paper",
        className,
      )}
    >
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          nearBottomRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-3.5 pb-6 pt-5 sm:px-4"
      >
        {versions.length === 0 && !live ? (
          <EmptyState
            canStart={draft.trim().length >= 2}
            onStart={submitDraft}
          />
        ) : (
          <div className="space-y-8">
            {versions.map((version) => (
              <VersionTurn
                key={version.id}
                version={version}
                isCurrent={version.id === currentVersionId}
                showSuggestions={
                  suggestionsVisible && version.id === currentVersionId
                }
                onSend={onSend}
              />
            ))}
            {live ? (
              <LiveTurn live={live} onStop={onStop} onRetry={onSend} />
            ) : null}
          </div>
        )}
      </div>

      {viewingHistory && displayedVersionId ? (
        <div className="shrink-0 border-t border-ink/[0.08] bg-paper px-3 py-3 sm:px-4">
          <div className="flex items-start gap-3 rounded-2xl border border-ink/[0.10] bg-[#efe3cd] px-3.5 py-3">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-muted">
              <History className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-ink/80">
                正在查看历史版本 v{displayedVersionNumber ?? "?"}
              </p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                恢复为当前版本后，才能继续对话修改。
              </p>
              {restoreError ? (
                <p className="mt-1 text-[11px] leading-5 text-accent">
                  {restoreError}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void Promise.resolve(onRestore(displayedVersionId))}
              disabled={restoringId === displayedVersionId}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-[11px] font-medium text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              {restoringId === displayedVersionId ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : null}
              设为当前
            </button>
          </div>
        </div>
      ) : (
        <div className="shrink-0 border-t border-ink/[0.08] bg-paper px-3 pb-3 pt-2.5 sm:px-4">
          <div
            className={cn(
              "rounded-[22px] border bg-surface p-2 shadow-[0_18px_40px_-32px_rgba(23,21,15,0.6)] transition focus-within:ring-4 focus-within:ring-accent/[0.05]",
              busy
                ? "border-ink/[0.06] opacity-75"
                : "border-ink/[0.10] focus-within:border-accent/40",
            )}
          >
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  submitDraft();
                }
              }}
              maxLength={maxPromptChars}
              rows={2}
              disabled={busy}
              aria-label="输入修改指令或新的想法"
              placeholder={
                busy
                  ? "智能体正在工作，完成后可以继续修改…"
                  : versions.length === 0
                    ? "描述你想构建的应用，点击发送开始…"
                    : "继续修改，比如：换成深色主题、加上导出、让手机端更好用…"
              }
              className="block max-h-[160px] min-h-[52px] w-full resize-none bg-transparent px-2 py-1.5 text-[13px] leading-6 text-ink outline-none placeholder:text-faint focus-visible:outline-none disabled:opacity-60"
            />
            <div className="flex items-center justify-between gap-2 px-1 pb-0.5 pt-1">
              <span className="hidden font-mono text-[9.5px] text-faint sm:block">
                ⌘ / Ctrl + ↵ 发送
              </span>
              <button
                type="button"
                onClick={submitDraft}
                disabled={!canSend}
                aria-label="发送"
                className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-30"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({
  canStart,
  onStart,
}: {
  canStart: boolean;
  onStart: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
      <div className="dot-grid flex h-16 w-16 items-center justify-center rounded-2xl border border-ink/[0.08] bg-surface">
        <LogoMark className="h-9 w-9" />
      </div>
      <p className="mt-4 text-[14px] font-semibold tracking-[-0.01em]">
        准备好开始构建
      </p>
      <p className="mt-2 max-w-[270px] text-[12px] leading-6 text-muted">
        你的描述已经放在下方输入框里。确认或修改后，点击发送，智能体会开始规划并编写应用。
      </p>
      <button
        type="button"
        onClick={onStart}
        disabled={!canStart}
        className="group mt-5 inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[12px] font-medium text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-35"
      >
        开始生成
        <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </button>
    </div>
  );
}

function VersionTurn({
  version,
  isCurrent,
  showSuggestions,
  onSend,
}: {
  version: VersionSummary;
  isCurrent: boolean;
  showSuggestions: boolean;
  onSend: (prompt: string) => void | Promise<void>;
}) {
  const isFirst = version.number === 1;

  return (
    <div>
      <UserBubble prompt={version.prompt} />
      <div className="mt-3 flex gap-2.5">
        <LogoMark className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1 rounded-2xl border border-ink/[0.08] bg-surface px-4 py-3 shadow-[0_16px_40px_-32px_rgba(23,21,15,0.55)]">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.16em] text-muted">
              Molecule
            </span>
            <span className="rounded-full border border-ink/[0.08] px-1.5 py-0.5 font-mono text-[9px] text-ink/50">
              v{version.number}
            </span>
            {isCurrent ? (
              <span className="rounded-full bg-lime/30 px-1.5 py-0.5 text-[9px] text-lime-ink">
                当前
              </span>
            ) : null}
            <span className="ml-auto font-mono text-[9px] text-faint">
              {formatTime(version.createdAt)}
            </span>
          </div>

          {isFirst && version.title ? (
            <h3 className="mt-2.5 text-[14.5px] font-semibold tracking-[-0.01em]">
              {version.title}
            </h3>
          ) : null}
          {isFirst && version.tagline ? (
            <p className="mt-0.5 text-[11.5px] text-muted">{version.tagline}</p>
          ) : null}

          <p className="mt-2.5 text-[12.5px] leading-6 text-ink/75">
            {version.summary ||
              (isFirst ? "应用已生成。" : "已完成这次更新。")}
          </p>

          {isFirst && version.features.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {version.features.map((feature) => (
                <span
                  key={feature}
                  className="rounded-full border border-ink/[0.08] bg-paper px-2 py-0.5 text-[10px] text-ink/55"
                >
                  {feature}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {showSuggestions ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 pl-[34px]">
          <span className="mr-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
            继续
          </span>
          {FOLLOW_UPS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => void Promise.resolve(onSend(suggestion))}
              className="rounded-full border border-ink/[0.10] bg-paper px-2.5 py-1 text-[10.5px] text-ink/60 transition hover:border-ink/25 hover:text-ink"
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function LiveTurn({
  live,
  onStop,
  onRetry,
}: {
  live: LiveGeneration;
  onStop: () => void;
  onRetry: (prompt: string) => void | Promise<void>;
}) {
  const codeTail = live.codeTail.split("\n").slice(-6).join("\n");

  return (
    <div>
      <UserBubble prompt={live.prompt} />
      <div className="mt-3 flex gap-2.5">
        <LogoMark className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1 rounded-2xl border border-ink/[0.08] bg-surface px-4 py-3 shadow-[0_16px_40px_-32px_rgba(23,21,15,0.55)]">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.16em] text-muted">
              Molecule
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-ink/[0.08] px-1.5 py-0.5 text-[9px] text-muted">
              {live.status === "running" ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  {live.isEdit ? "更新中" : "构建中"}
                </>
              ) : live.status === "stopped" ? (
                "已停止"
              ) : (
                "未完成"
              )}
            </span>
            <span className="ml-auto flex items-center gap-2">
              {live.status === "running" ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="text-[10.5px] text-muted underline-offset-2 transition hover:text-ink hover:underline"
                >
                  停止
                </button>
              ) : null}
              <span className="font-mono text-[9px] text-faint">
                {formatTime(live.startedAt)}
              </span>
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {STEP_ORDER.map((step) => (
              <StepRow key={step} step={step} status={live.steps[step]} live={live} />
            ))}
          </div>

          {live.plan ? (
            <div className="mt-3 rounded-xl border border-ink/[0.07] bg-paper/70 px-3 py-2.5">
              {!live.isEdit && live.plan.title ? (
                <p className="text-[13px] font-semibold tracking-[-0.01em]">
                  {live.plan.title}
                </p>
              ) : null}
              <p
                className={cn(
                  "text-[12px] leading-5 text-ink/70",
                  !live.isEdit && live.plan.title ? "mt-1" : "",
                )}
              >
                {live.plan.summary}
              </p>
              {!live.isEdit && live.plan.features.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {live.plan.features.map((feature) => (
                    <span
                      key={feature}
                      className="rounded-full border border-ink/[0.08] bg-surface px-2 py-0.5 text-[10px] text-ink/55"
                    >
                      {feature}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {live.status === "running" && live.steps.code === "running" ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-ink/[0.10] bg-canvas text-paper">
              <div className="flex items-center justify-between px-3 pt-2 font-mono text-[9px] uppercase tracking-[0.12em] text-paper/35">
                <span>index.html</span>
                <span>{live.codeChars} chars</span>
              </div>
              <pre className="h-[104px] overflow-hidden whitespace-pre px-3 pb-3 pt-1.5 font-mono text-[10px] leading-4 text-paper/55">
                {codeTail || "// waiting for the first token…"}
                <span className="caret-blink" />
              </pre>
            </div>
          ) : null}

          {live.status === "error" || live.status === "stopped" ? (
            <div
              className={cn(
                "mt-3 rounded-xl border px-3 py-2.5",
                live.status === "error"
                  ? "border-accent/25 bg-accent/[0.06]"
                  : "border-ink/[0.08] bg-paper/70",
              )}
            >
              <div className="flex items-start gap-2">
                {live.status === "error" ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                ) : (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                )}
                <p className="min-w-0 flex-1 text-[12px] leading-5 text-ink/75">
                  {live.status === "error"
                    ? live.error || "生成失败了，请重试。"
                    : "已停止生成。"}
                </p>
                <button
                  type="button"
                  onClick={() => void Promise.resolve(onRetry(live.prompt))}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-ink/[0.12] bg-surface px-2.5 py-1 text-[10.5px] text-ink/70 transition hover:border-ink/25 hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" />
                  重试
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function UserBubble({ prompt }: { prompt: string }) {
  return (
    <div className="flex justify-end">
      <div className="thin-scrollbar max-h-52 max-w-[88%] overflow-y-auto whitespace-pre-wrap break-words rounded-[18px] rounded-br-[6px] bg-ink px-4 py-2.5 text-[12.5px] leading-6 text-paper shadow-[0_12px_30px_-22px_rgba(23,21,15,0.8)]">
        {prompt}
      </div>
    </div>
  );
}

function StepRow({
  step,
  status,
  live,
}: {
  step: StepName;
  status: StepStatus;
  live: LiveGeneration;
}) {
  let meta = "";
  if (step === "plan" && status === "done" && live.plan) {
    meta =
      live.plan.features.length > 0
        ? `${live.plan.features.length} 个功能`
        : "已定稿";
  }
  if (step === "code" && (status === "running" || status === "done")) {
    meta = live.codeChars > 0 ? `${live.codeChars} 字符` : "";
  }

  return (
    <div className="flex items-center gap-2.5">
      <StepIcon status={status} />
      <span
        className={cn(
          "text-[12px]",
          status === "idle" && "text-faint",
          status === "running" && "text-ink",
          status === "done" && "text-ink/65",
          status === "error" && "text-ink/80",
          status === "stopped" && "text-muted",
        )}
      >
        {STEP_LABELS[step]}
      </span>
      {meta ? (
        <span className="ml-auto font-mono text-[9px] text-faint">{meta}</span>
      ) : null}
    </div>
  );
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "running") {
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />;
  }
  if (status === "done") {
    return (
      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-lime/40 text-lime-ink">
        <Check className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-accent/15 text-accent">
        <X className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === "stopped") {
    return (
      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-ink/[0.08]">
        <span className="h-[1.5px] w-2 bg-muted" />
      </span>
    );
  }
  return <span className="h-3.5 w-3.5 rounded-full border border-ink/15" />;
}
