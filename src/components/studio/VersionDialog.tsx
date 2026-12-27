"use client";

import { AlertTriangle, Clock, Loader2, RotateCcw } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import type { VersionSummary } from "@/lib/types";

export function VersionDialog({
  open,
  onClose,
  versions,
  currentVersionId,
  displayedVersionId,
  publishedVersionId,
  busy,
  restoringId,
  error,
  onPreview,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  versions: VersionSummary[];
  currentVersionId: string | null;
  displayedVersionId: string | null;
  publishedVersionId: string | null;
  busy: boolean;
  restoringId: string | null;
  error: string | null;
  onPreview: (versionId: string) => void;
  onRestore: (versionId: string) => void | Promise<void>;
}) {
  const ordered = [...versions].reverse();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="版本历史"
      description="每次生成都会保存一个完整版本，可以随时预览或恢复。"
      className="sm:max-w-[560px]"
    >
      <div>
        {error ? (
          <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-accent/20 bg-accent/[0.06] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#8f2d18] sm:mx-6">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {ordered.length === 0 ? (
          <p className="px-5 py-10 text-center text-[12px] text-muted sm:px-6">
            还没有保存的版本。
          </p>
        ) : (
          <div className="divide-y divide-ink/[0.07]">
            {ordered.map((version) => {
              const isCurrent = version.id === currentVersionId;
              const isDisplayed = version.id === displayedVersionId;
              const isPublished = version.id === publishedVersionId;
              const isRestoring = restoringId === version.id;
              return (
                <div key={version.id} className="px-5 py-4 sm:px-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-ink/[0.10] px-2 py-0.5 font-mono text-[9.5px] text-ink/60">
                          v{version.number}
                        </span>
                        {isCurrent ? (
                          <span className="rounded-full bg-lime/35 px-2 py-0.5 text-[9px] text-lime-ink">
                            当前
                          </span>
                        ) : null}
                        {isPublished ? (
                          <span className="rounded-full bg-accent/[0.10] px-2 py-0.5 text-[9px] text-accent">
                            已发布
                          </span>
                        ) : null}
                        {isDisplayed ? (
                          <span className="rounded-full bg-ink/[0.07] px-2 py-0.5 text-[9px] text-ink/55">
                            预览中
                          </span>
                        ) : null}
                      </div>
                      {version.number === 1 && version.title ? (
                        <p className="mt-2 truncate text-[13px] font-semibold tracking-[-0.01em]">
                          {version.title}
                        </p>
                      ) : null}
                      <p className="mt-1.5 line-clamp-2 text-[12px] leading-5 text-ink/70">
                        {version.summary || "已生成新的版本。"}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5 font-mono text-[9px] text-faint">
                        <Clock className="h-3 w-3" />
                        {formatDateTime(version.createdAt)}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPreview(version.id)}
                        disabled={isDisplayed}
                        className="rounded-full border border-ink/[0.12] bg-surface px-3 py-1.5 text-[10.5px] text-ink/70 transition hover:border-ink/25 hover:text-ink disabled:pointer-events-none disabled:opacity-35"
                      >
                        {isDisplayed ? "预览中" : "预览"}
                      </button>
                      {!isCurrent ? (
                        <button
                          type="button"
                          onClick={() =>
                            void Promise.resolve(onRestore(version.id))
                          }
                          disabled={busy || Boolean(restoringId)}
                          title={busy ? "生成完成后可以恢复版本" : undefined}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[10.5px] transition",
                            "bg-ink text-paper hover:bg-accent",
                            "disabled:pointer-events-none disabled:opacity-35",
                          )}
                        >
                          {isRestoring ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          设为当前
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
