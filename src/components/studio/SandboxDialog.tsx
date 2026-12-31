"use client";

import {
  AlertTriangle,
  Clock,
  CloudOff,
  Image as ImageIcon,
  Loader2,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { SandboxRun, SandboxRunStatus } from "@/lib/types";
import { Modal } from "@/components/ui/Modal";

const TRIGGER_LABEL: Record<SandboxRun["trigger"], string> = {
  generate: "生成后",
  restore: "回滚后",
  publish: "发布后",
};

function statusCopy(status: SandboxRunStatus): {
  label: string;
  detail: string;
  tone: "ok" | "error" | "warn" | "muted";
} {
  switch (status) {
    case "ok":
      return {
        label: "隔离执行通过",
        detail: "页面已成功在独立容器中加载并执行，未捕获未处理异常。",
        tone: "ok",
      };
    case "qa_failed":
      return {
        label: "交互 QA 未通过",
        detail: "页面加载正常，但自动点击/输入检查有步骤失败；请查看下方 QA 步骤。",
        tone: "error",
      };
    case "runtime_error":
      return {
        label: "执行完成，发现运行时错误",
        detail: "页面可以在浏览器打开，但服务端执行时捕获到未处理异常。",
        tone: "error",
      };
    case "timeout":
      return {
        label: "执行超时",
        detail: "页面可能包含死循环或阻塞脚本，浏览器已被强制终止。",
        tone: "error",
      };
    case "unavailable":
      return {
        label: "沙箱服务不可用",
        detail: "本次没有完成服务端执行，只保留了浏览器侧预览。",
        tone: "warn",
      };
    case "skipped":
      return {
        label: "未配置沙箱服务",
        detail: "本地测试环境没有配置独立执行沙箱，生产环境会启用。",
        tone: "muted",
      };
  }
}

function StatusIcon({
  status,
  className,
}: {
  status: SandboxRunStatus;
  className?: string;
}) {
  if (status === "ok") return <ShieldCheck className={className} />;
  if (
    status === "qa_failed" ||
    status === "runtime_error" ||
    status === "timeout"
  ) {
    return <ShieldAlert className={className} />;
  }
  if (status === "unavailable") return <ShieldX className={className} />;
  if (status === "skipped") return <Shield className={className} />;
  return <Loader2 className={className} />;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function SandboxDialog({
  open,
  onClose,
  report,
}: {
  open: boolean;
  onClose: () => void;
  report: SandboxRun | null;
}) {
  const copy = report ? statusCopy(report.status) : null;
  const interactions = report?.interactions ?? [];
  const passedInteractions = interactions.filter(
    (item) => item.status === "passed",
  ).length;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="后端执行沙箱"
      description="生成的 HTML 会在独立的 Chromium 容器中重新执行；它没有平台数据库、模型密钥和外网访问能力。"
      className="sm:max-w-[760px]"
    >
      <div className="space-y-4 p-5 sm:p-6">
        {report && copy ? (
          <>
            <div
              className={cn(
                "flex items-start gap-3 rounded-2xl border p-4",
                copy.tone === "ok" &&
                  "border-lime-ink/20 bg-lime/15 text-ink",
                copy.tone === "error" &&
                  "border-accent/25 bg-accent/[0.07] text-ink",
                copy.tone === "warn" &&
                  "border-accent/20 bg-accent/[0.05] text-ink",
                copy.tone === "muted" &&
                  "border-ink/[0.10] bg-paper text-ink",
              )}
            >
              <StatusIcon
                status={report.status}
                className={cn(
                  "mt-0.5 h-5 w-5 shrink-0",
                  copy.tone === "ok" && "text-lime-ink",
                  copy.tone === "error" && "text-accent",
                  copy.tone === "warn" && "text-accent",
                  copy.tone === "muted" && "text-muted",
                )}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-semibold">{copy.label}</p>
                  <span className="rounded-full border border-ink/[0.12] bg-surface px-2 py-0.5 text-[10px] text-muted">
                    独立后端
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-5 text-muted">
                  {copy.detail}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-faint">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatDuration(report.durationMs)}
                  </span>
                  <span>{TRIGGER_LABEL[report.trigger] ?? report.trigger}</span>
                  <span>
                    {report.blockedRequests > 0
                      ? `已阻断 ${report.blockedRequests} 个外部请求`
                      : "未发现外部请求"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CloudOff className="h-3 w-3" />
                    断网执行
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-ink/[0.08] bg-paper px-3 py-2">
                <div className="text-[10px] text-faint">交互元素</div>
                <div className="mt-0.5 text-[16px] font-semibold text-ink">
                  {report.interactiveElements}
                </div>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-paper px-3 py-2">
                <div className="text-[10px] text-faint">运行时异常</div>
                <div className="mt-0.5 text-[16px] font-semibold text-ink">
                  {report.errors.length}
                </div>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-paper px-3 py-2">
                <div className="text-[10px] text-faint">交互 QA</div>
                <div className="mt-0.5 text-[16px] font-semibold text-ink">
                  {interactions.length > 0
                    ? `${passedInteractions}/${interactions.length}`
                    : "—"}
                </div>
              </div>
              <div className="col-span-2 rounded-xl border border-ink/[0.08] bg-paper px-3 py-2 sm:col-span-1">
                <div className="text-[10px] text-faint">页面标题</div>
                <div className="mt-0.5 truncate text-[13px] font-medium text-ink">
                  {report.title || "（空）"}
                </div>
              </div>
            </div>

            {report.screenshotDataUrl ? (
              <figure className="overflow-hidden rounded-2xl border border-ink/[0.10] bg-ink/[0.03]">
                <div className="flex items-center gap-1.5 border-b border-ink/[0.07] px-3 py-2 text-[10px] text-muted">
                  <ImageIcon className="h-3.5 w-3.5" />
                  服务端截图
                  <span className="ml-auto font-mono text-[9px] text-faint">
                    1280 × 800
                  </span>
                </div>
                {/* Data URL is validated by the server before storage. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={report.screenshotDataUrl}
                  alt="生成应用在服务端沙箱中的截图"
                  loading="lazy"
                  className="block max-h-[420px] w-full object-contain bg-white"
                />
              </figure>
            ) : null}

            {interactions.length > 0 ? (
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-muted">
                  交互 QA
                  <span className="ml-1.5 font-normal text-faint">
                    通过 {passedInteractions} / 共 {interactions.length}
                  </span>
                </p>
                <ul className="space-y-2">
                  {interactions.map((item, index) => (
                    <li
                      key={`${index}-${item.name}`}
                      className="rounded-xl border border-ink/[0.08] bg-paper px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            item.status === "passed" && "bg-lime-ink",
                            item.status === "failed" && "bg-accent",
                            item.status === "skipped" && "bg-ink/25",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                          {item.name}
                        </span>
                        <span className="shrink-0 text-[10px] text-faint">
                          {formatDuration(item.durationMs)}
                        </span>
                      </div>
                      <ul className="mt-1.5 space-y-1 pl-3.5">
                        {item.steps.map((step, stepIndex) => (
                          <li
                            key={`${stepIndex}-${step.detail}`}
                            className="flex items-start gap-1.5 font-mono text-[10px] leading-4 text-ink/60"
                          >
                            <span
                              className={
                                step.ok ? "text-lime-ink" : "text-accent"
                              }
                            >
                              {step.ok ? "✓" : "✗"}
                            </span>
                            <span className="min-w-0 break-words">
                              {step.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[10px] leading-4 text-faint">
                  有 qa.json 时执行模型定义的检查；没有时执行安全的自动输入/点击探测。
                </p>
              </div>
            ) : null}

            {report.errors.length > 0 ? (
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-accent">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  运行时异常
                </p>
                <ul className="space-y-1.5">
                  {report.errors.map((error, index) => (
                    <li
                      key={`${index}-${error}`}
                      className="rounded-lg border border-accent/15 bg-accent/[0.05] px-3 py-2 font-mono text-[10.5px] leading-5 text-ink/80"
                    >
                      {error}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {report.consoleErrors.length > 0 ? (
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-muted">
                  控制台错误
                </p>
                <ul className="space-y-1.5">
                  {report.consoleErrors.map((error, index) => (
                    <li
                      key={`${index}-${error}`}
                      className="rounded-lg border border-ink/[0.08] bg-paper px-3 py-2 font-mono text-[10.5px] leading-5 text-ink/70"
                    >
                      {error}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-xl border border-ink/[0.08] bg-paper px-3 py-2.5 text-[10px] leading-4 text-faint">
              <Server className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <p>
                执行发生在独立的 <span className="font-medium text-muted">molecule-sandbox</span>{" "}
                服务里：每个任务使用独立 Chromium 上下文，拦截全部网络请求，不携带
                Turso 或模型密钥。截图与错误只对项目所有者可见。
              </p>
            </div>
          </>
        ) : (
          <div className="rounded-2xl border border-ink/[0.08] bg-paper p-5 text-center">
            <Shield className="mx-auto h-7 w-7 text-ink/20" />
            <p className="mt-3 text-[13px] font-medium text-ink">
              这个版本还没有服务端执行记录
            </p>
            <p className="mx-auto mt-1 max-w-md text-[11.5px] leading-5 text-muted">
              生成、回滚或发布新版本后，Molecule 会把 HTML 送进独立后端沙箱执行，
              并在这里保留结果。旧版本不会自动补跑。
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
