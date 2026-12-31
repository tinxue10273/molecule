"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, ExternalLink, Globe, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { formatDateTime } from "@/lib/format";
import type { ProjectRecord, VersionSummary } from "@/lib/types";

function PublishButton({
  busy,
  label,
  onClick,
  disabled,
}: {
  busy: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[12.5px] font-medium text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
      {busy ? "正在发布…" : label}
    </button>
  );
}

export function ShareDialog({
  open,
  onClose,
  project,
  versions,
  busy,
  error,
  onPublish,
  onUnpublish,
  onSetSharedWrites,
}: {
  open: boolean;
  onClose: () => void;
  project: ProjectRecord;
  versions: VersionSummary[];
  busy: boolean;
  error: string | null;
  onPublish: () => void | Promise<void>;
  onUnpublish: () => void | Promise<void>;
  onSetSharedWrites: (enabled: boolean) => void | Promise<void>;
}) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const shareUrl = project.shareToken ? `${origin}/s/${project.shareToken}` : null;
  const published = Boolean(project.shareToken && project.publishedVersionId);
  const publishedVersion = versions.find(
    (version) => version.id === project.publishedVersionId,
  );
  const currentVersion = versions.find(
    (version) => version.id === project.currentVersionId,
  );
  const hasUpdate =
    published && project.currentVersionId !== project.publishedVersionId;
  const copied = copiedUrl !== null && copiedUrl === shareUrl;
  const copyFailed = failedUrl !== null && failedUrl === shareUrl;

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  async function copyLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(shareUrl);
      setFailedUrl(null);
    } catch {
      setFailedUrl(shareUrl);
      setCopiedUrl(null);
      inputRef.current?.focus();
      inputRef.current?.select();
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedUrl(null), 1800);
  }

  function handleUnpublish() {
    if (!confirmUnpublish) {
      setConfirmUnpublish(true);
      return;
    }
    setConfirmUnpublish(false);
    void Promise.resolve(onUnpublish());
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="分享与发布"
      description="发布当前版本，生成一个可以发送给任何人的链接。"
      className="sm:max-w-[540px]"
    >
      <div className="space-y-4 px-5 py-5 sm:px-6">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-accent/20 bg-accent/[0.06] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#8f2d18]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {published && shareUrl ? (
          <>
            <div className="flex items-start gap-3 rounded-2xl border border-lime/30 bg-lime/[0.14] px-4 py-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lime/50 text-lime-ink">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              <div>
                <p className="text-[12.5px] font-medium text-ink">
                  已发布 v{publishedVersion?.number ?? "?"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {project.publishedAt
                    ? `发布于 ${formatDateTime(project.publishedAt)}`
                    : "这个链接现在可以访问"}
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="share-link"
                className="text-[11px] font-medium text-ink/70"
              >
                公开链接
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="share-link"
                  ref={inputRef}
                  value={shareUrl}
                  readOnly
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-ink/[0.10] bg-paper/70 px-3 font-mono text-[11px] text-ink/75 outline-none focus:border-accent/40"
                />
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-ink/[0.12] bg-surface px-3.5 text-[11.5px] font-medium text-ink/75 transition hover:border-ink/25 hover:text-ink"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-lime-ink" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "已复制" : "复制"}
                </button>
              </div>
              {copyFailed ? (
                <p className="mt-1.5 text-[10.5px] text-accent">
                  复制失败，请手动选择链接后复制。
                </p>
              ) : (
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  任何拿到链接的人都能访问。链接不会被搜索引擎收录。
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-ink/[0.08] bg-paper/70 px-4 py-3">
              <input
                type="checkbox"
                checked={project.sharedWrites}
                disabled={busy}
                onChange={(event) =>
                  void Promise.resolve(
                    onSetSharedWrites(event.target.checked),
                  )
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#17150f]"
              />
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-ink">
                  允许分享页写入共享数据
                </span>
                <span className="mt-1 block text-[11px] leading-5 text-muted">
                  开启后，访客在分享页里的应用数据会写回同一份服务端存储，
                  作者和所有访客共享同一状态；关闭时分享页保持只读。默认关闭。
                </span>
              </span>
            </label>

            {hasUpdate ? (
              <div className="rounded-2xl border border-accent/20 bg-accent/[0.06] px-4 py-3">
                <p className="text-[12px] font-medium text-ink">
                  当前版本 v{currentVersion?.number ?? "?"} 有更新尚未发布
                </p>
                <p className="mt-1 text-[11px] leading-5 text-muted">
                  更新后会用当前版本替换链接中的内容，链接地址保持不变。
                </p>
                <button
                  type="button"
                  onClick={() => void Promise.resolve(onPublish())}
                  disabled={busy}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-[11.5px] font-medium text-paper transition hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  更新发布到 v{currentVersion?.number ?? "?"}
                </button>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.08] pt-3">
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/[0.12] px-3.5 py-2 text-[11.5px] text-ink/70 transition hover:border-ink/25 hover:text-ink"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                打开分享页
              </a>
              <button
                type="button"
                onClick={handleUnpublish}
                disabled={busy}
                className="text-[11px] text-accent underline-offset-2 transition hover:underline disabled:pointer-events-none disabled:opacity-40"
              >
                {confirmUnpublish ? "确认取消发布？" : "取消发布"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-ink/[0.08] bg-paper/70 px-4 py-6 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-ink/[0.05] text-ink/60">
                <Globe className="h-5 w-5" />
              </div>
              <p className="mt-3 text-[13px] font-medium">
                生成一个可以公开访问的链接
              </p>
              <p className="mx-auto mt-1.5 max-w-[370px] text-[11.5px] leading-6 text-muted">
                任何拿到链接的人都能直接使用这个应用。发布的是当前版本的快照，之后的修改不会自动同步。
              </p>
            </div>

            <div className="flex flex-col items-center gap-2">
              <PublishButton
                busy={busy}
                label={
                  currentVersion
                    ? `发布 v${currentVersion.number}`
                    : "还没有可发布的版本"
                }
                disabled={!currentVersion}
                onClick={() => void Promise.resolve(onPublish())}
              />
              <p className="text-[10.5px] text-faint">
                链接不会被搜索引擎收录，可以随时取消发布。
              </p>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
