"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format";
import { IFRAME_SANDBOX } from "@/lib/sandbox";
import type {
  ProjectFile,
  ProjectRecord,
  VersionSummary,
} from "@/lib/types";
import type { PreviewView } from "./types";

export type PreviewCodeState = {
  loading: boolean;
  files?: ProjectFile[];
  error?: string;
};

type PreviewPanelProps = {
  className?: string;
  project: ProjectRecord;
  displayedVersion: VersionSummary | null;
  displayedVersionId: string | null;
  view: PreviewView;
  onViewChange: (view: PreviewView) => void;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  busy: boolean;
  code: PreviewCodeState;
  onRetryCode?: () => void;
  previewErrors: string[];
  onDismissError: () => void;
  onFixError: (message: string) => void;
  canAutoFix: boolean;
};

export function PreviewPanel({
  className,
  project,
  displayedVersion,
  displayedVersionId,
  view,
  onViewChange,
  iframeRef,
  busy,
  code,
  onRetryCode,
  previewErrors,
  onDismissError,
  onFixError,
  canAutoFix,
}: PreviewPanelProps) {
  // Client-only gate: the iframe is mounted after hydration so its load event
  // can never fire before React attaches onLoad during hydration.
  const [hydrated, setHydrated] = useState(false);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadedFrameKey, setLoadedFrameKey] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{
    versionId: string;
    path: string;
    state: "copied" | "failed";
  } | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const frameKey = displayedVersionId
    ? `${displayedVersionId}-${reloadNonce}`
    : null;
  const previewLoading = frameKey !== null && loadedFrameKey !== frameKey;
  const files = useMemo(() => code.files ?? [], [code.files]);
  const selectedFile =
    files.find((file) => file.path === selectedPath) ??
    files.find((file) => file.path.toLowerCase() === "index.html") ??
    files[0] ??
    null;
  const selectedContent = selectedFile?.content ?? "";
  const copyState =
    displayedVersionId &&
    selectedFile &&
    copyStatus?.versionId === displayedVersionId &&
    copyStatus.path === selectedFile.path
      ? copyStatus.state
      : "idle";

  const previewUrl = displayedVersionId
    ? `/api/preview/${project.id}?v=${encodeURIComponent(displayedVersionId)}`
    : null;
  const downloadUrl = displayedVersionId
    ? `/api/projects/${project.id}/export?v=${encodeURIComponent(displayedVersionId)}`
    : null;
  const downloadZipUrl = displayedVersionId
    ? `/api/projects/${project.id}/export?v=${encodeURIComponent(displayedVersionId)}&format=zip`
    : null;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time mount flag for the iframe gate above
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || !frameKey) return;
    // A generated app can reference a remote font or image that stalls the
    // iframe load event. Never keep the preview behind the loading veil forever.
    const timer = window.setTimeout(() => {
      setLoadedFrameKey(frameKey);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [frameKey, hydrated]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const lines = useMemo(
    () => (selectedContent ? selectedContent.split("\n") : []),
    [selectedContent],
  );
  const latestError =
    previewErrors.length > 0 ? previewErrors[previewErrors.length - 1] : null;

  function reloadPreview() {
    onDismissError();
    setReloadNonce((value) => value + 1);
  }

  async function copyCode() {
    if (!selectedFile || code.loading || !displayedVersionId) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopyStatus({
        versionId: displayedVersionId,
        path: selectedFile.path,
        state: "copied",
      });
    } catch {
      setCopyStatus({
        versionId: displayedVersionId,
        path: selectedFile.path,
        state: "failed",
      });
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyStatus(null), 1800);
  }

  return (
    <div
      className={cn(
        "relative min-h-0 flex-col overflow-hidden bg-canvas",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="dot-grid-dark pointer-events-none absolute inset-0 opacity-40"
      />

      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-canvas-line/70 bg-canvas/85 px-3 py-2 backdrop-blur sm:px-4">
        <div className="inline-flex items-center gap-0.5 rounded-full border border-canvas-line bg-canvas-card/70 p-0.5">
          <button
            type="button"
            onClick={() => onViewChange("preview")}
            aria-pressed={view === "preview"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] transition",
              view === "preview"
                ? "bg-paper text-ink"
                : "text-paper/55 hover:text-paper",
            )}
          >
            <Eye className="h-3.5 w-3.5" />
            预览
          </button>
          <button
            type="button"
            onClick={() => onViewChange("code")}
            aria-pressed={view === "code"}
            disabled={!displayedVersionId}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] transition disabled:pointer-events-none disabled:opacity-30",
              view === "code"
                ? "bg-paper text-ink"
                : "text-paper/55 hover:text-paper",
            )}
          >
            <Code2 className="h-3.5 w-3.5" />
            代码
          </button>
        </div>

        {view === "preview" ? (
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center gap-0.5 rounded-full border border-canvas-line bg-canvas-card/70 p-0.5">
              <button
                type="button"
                onClick={() => setDevice("desktop")}
                aria-label="桌面预览"
                aria-pressed={device === "desktop"}
                title="桌面预览"
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-full transition",
                  device === "desktop"
                    ? "bg-paper text-ink"
                    : "text-paper/45 hover:text-paper",
                )}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDevice("mobile")}
                aria-label="手机预览"
                aria-pressed={device === "mobile"}
                title="手机预览"
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-full transition",
                  device === "mobile"
                    ? "bg-paper text-ink"
                    : "text-paper/45 hover:text-paper",
                )}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={reloadPreview}
              aria-label="重新加载预览"
              title="重新加载预览"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-paper/55 transition hover:bg-paper/10 hover:text-paper"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <span className="pr-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/30">
            原始代码
          </span>
        )}
      </div>

      <div className="relative z-10 min-h-0 flex-1 p-3 sm:p-4">
        {displayedVersionId ? (
          <>
            <div
              className={cn(
                "h-full",
                view === "preview" ? "block" : "hidden",
              )}
            >
              <div
                className={cn(
                  "relative mx-auto h-full overflow-hidden border border-canvas-line bg-white shadow-[0_36px_90px_-32px_rgba(0,0,0,0.8)]",
                  device === "mobile"
                    ? "w-full max-w-[390px] rounded-[28px]"
                    : "w-full rounded-2xl",
                )}
              >
                {hydrated ? (
                  <iframe
                    key={frameKey ?? "preview"}
                    ref={iframeRef}
                    src={previewUrl ?? undefined}
                    title={displayedVersion?.title || project.title}
                    sandbox={IFRAME_SANDBOX}
                    allow="clipboard-write"
                    referrerPolicy="no-referrer"
                    onLoad={() => setLoadedFrameKey(frameKey)}
                    className="absolute inset-0 h-full w-full border-0 bg-white"
                  />
                ) : null}
                {previewLoading ? (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white">
                    <div className="text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-accent" />
                      <p className="mt-3 text-[11px] text-muted">正在准备预览…</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className={cn("h-full", view === "code" ? "block" : "hidden")}>
              <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-canvas-line bg-[#100e0a]">
                <div className="flex h-[46px] shrink-0 items-center justify-between gap-3 border-b border-canvas-line/80 px-4">
                  <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-paper/60">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-paper/40" />
                    <span className="truncate">
                      {selectedFile?.path ?? "index.html"}
                    </span>
                    {selectedFile ? (
                      <span className="hidden truncate text-paper/25 sm:inline">
                        ·{" "}
                        {formatBytes(
                          new TextEncoder().encode(selectedContent).length,
                        )}{" "}
                        · {lines.length} 行
                      </span>
                    ) : null}
                    {files.length > 1 ? (
                      <span className="hidden shrink-0 rounded-full border border-paper/10 px-2 py-0.5 text-[9px] text-paper/35 md:inline">
                        {files.length} 个文件
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void copyCode()}
                      disabled={!selectedFile || code.loading}
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] text-paper/60 transition hover:bg-paper/10 hover:text-paper disabled:pointer-events-none disabled:opacity-30"
                    >
                      {copyState === "copied" ? (
                        <Check className="h-3.5 w-3.5 text-lime" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copyState === "copied"
                        ? "已复制"
                        : copyState === "failed"
                          ? "复制失败"
                          : "复制"}
                    </button>
                    {downloadUrl ? (
                      <a
                        href={downloadUrl}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] text-paper/60 transition hover:bg-paper/10 hover:text-paper"
                      >
                        <Download className="h-3.5 w-3.5" />
                        导出
                      </a>
                    ) : null}
                    {downloadZipUrl && files.length > 1 ? (
                      <a
                        href={downloadZipUrl}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] text-paper/60 transition hover:bg-paper/10 hover:text-paper"
                      >
                        <Download className="h-3.5 w-3.5" />
                        源码 ZIP
                      </a>
                    ) : null}
                  </div>
                </div>

                {files.length > 0 ? (
                  <div
                    role="tablist"
                    aria-label="项目文件"
                    className="dark-scrollbar flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-canvas-line/70 px-2"
                  >
                    {files.map((file) => {
                      const active = selectedFile?.path === file.path;
                      return (
                        <button
                          key={file.path}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedPath(file.path)}
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-1 font-mono text-[10px] transition",
                            active
                              ? "bg-paper/10 text-paper"
                              : "text-paper/40 hover:bg-paper/[0.06] hover:text-paper/70",
                          )}
                        >
                          {file.path}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                <div className="dark-scrollbar min-h-0 flex-1 overflow-y-auto">
                  {code.loading ? (
                    <div className="flex h-full items-center justify-center">
                      <div className="text-center">
                        <Loader2 className="mx-auto h-4 w-4 animate-spin text-paper/40" />
                        <p className="mt-2 text-[11px] text-paper/35">
                          正在读取源码…
                        </p>
                      </div>
                    </div>
                  ) : code.error ? (
                    <div className="flex h-full items-center justify-center px-6 text-center">
                      <div>
                        <p className="text-[12.5px] leading-6 text-paper/60">
                          {code.error}
                        </p>
                        {onRetryCode ? (
                          <button
                            type="button"
                            onClick={onRetryCode}
                            className="mt-3 rounded-full border border-paper/15 px-3 py-1.5 text-[11px] text-paper/70 transition hover:border-paper/30 hover:text-paper"
                          >
                            重试
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : selectedFile ? (
                    <div className="flex min-h-full items-stretch font-mono text-[11px] leading-5">
                      <div
                        aria-hidden="true"
                        className="select-none border-r border-canvas-line/60 px-3 py-3 text-right text-paper/25"
                      >
                        {lines.map((_, index) => (
                          <div key={index}>{index + 1}</div>
                        ))}
                      </div>
                      <pre className="min-w-0 flex-1 overflow-x-auto px-4 py-3 text-paper/80">
                        <code>{selectedContent}</code>
                      </pre>
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center text-[11px] text-paper/30">
                      暂无可查看的代码
                    </div>
                  )}
                </div>
              </div>
            </div>

            {view === "preview" && latestError ? (
              <div className="absolute inset-x-3 bottom-3 z-30 mx-auto flex max-w-[720px] flex-col gap-3 rounded-2xl border border-accent/30 bg-[#2b1711]/95 px-4 py-3 text-paper shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)] backdrop-blur sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-accent-soft">
                      预览时出现错误
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[12px] leading-5 text-paper/70">
                      {latestError}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={onDismissError}
                    className="rounded-full px-3 py-1.5 text-[11px] text-paper/50 transition hover:text-paper"
                  >
                    忽略
                  </button>
                  <button
                    type="button"
                    onClick={() => onFixError(latestError)}
                    disabled={!canAutoFix}
                    title={!canAutoFix ? "停止生成或恢复为当前版本后可用" : undefined}
                    className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1.5 text-[11px] font-medium text-ink transition hover:bg-lime disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    让 AI 修复
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <PreviewPlaceholder busy={busy} />
        )}
      </div>
    </div>
  );
}

function PreviewPlaceholder({ busy }: { busy: boolean }) {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden rounded-2xl border border-canvas-line/60 bg-canvas-card/40">
      <div className="dot-grid-dark absolute inset-0 opacity-30" />
      <div className="relative max-w-[300px] px-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-canvas-line bg-canvas-card">
          <Sparkles className="h-5 w-5 text-accent" />
        </div>
        <p className="mt-4 text-[14px] font-medium text-paper">
          {busy ? "正在构建第一个版本…" : "还没有可预览的应用"}
        </p>
        <p className="mt-2 text-[12px] leading-5 text-paper/45">
          {busy
            ? "智能体正在规划并编写代码，完成后会自动显示在这里。"
            : "在左侧描述一个想法并发送，生成结果会出现在这里。"}
        </p>
        {busy ? (
          <Loader2 className="mx-auto mt-4 h-4 w-4 animate-spin text-lime" />
        ) : null}
      </div>
    </div>
  );
}
