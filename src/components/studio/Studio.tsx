"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Eye,
  History,
  MessageSquare,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { cn } from "@/lib/cn";
import {
  MAX_STORAGE_ENTRIES,
  MAX_STORAGE_KEY_CHARS,
  MAX_STORAGE_VALUE_CHARS,
} from "@/lib/limits";
import { readSseStream } from "@/lib/sse";
import type {
  Plan,
  ProjectDetail,
  ProjectFile,
  ProjectRecord,
  SandboxInteraction,
  SandboxRun,
  SandboxRunStatus,
  VersionSummary,
} from "@/lib/types";
import { ChatPanel } from "./ChatPanel";
import { PreviewPanel, type PreviewCodeState } from "./PreviewPanel";
import { SandboxDialog } from "./SandboxDialog";
import { ShareDialog } from "./ShareDialog";
import { VersionDialog } from "./VersionDialog";
import type {
  LiveGeneration,
  PreviewView,
  StepName,
  StepStatus,
} from "./types";

type StudioProps = {
  initial: ProjectDetail;
  autostart: boolean;
  maxPromptChars: number;
};

function isStepName(value: unknown): value is StepName {
  return (
    value === "plan" ||
    value === "code" ||
    value === "validate" ||
    value === "sandbox"
  );
}

function isStepStatus(value: unknown): value is StepStatus {
  return (
    value === "idle" ||
    value === "running" ||
    value === "done" ||
    value === "error"
  );
}

function settleRunningSteps(
  steps: Record<StepName, StepStatus>,
  replacement: "error" | "stopped",
): Record<StepName, StepStatus> {
  const next = { ...steps };
  for (const step of ["plan", "code", "validate", "sandbox"] as StepName[]) {
    if (next[step] === "running") next[step] = replacement;
  }
  return next;
}

function readPlan(value: unknown): Plan | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const plan: Plan = {
    title: typeof data.title === "string" ? data.title : "",
    tagline: typeof data.tagline === "string" ? data.tagline : "",
    summary: typeof data.summary === "string" ? data.summary : "",
    features: Array.isArray(data.features)
      ? data.features.filter((item): item is string => typeof item === "string")
      : [],
  };
  if (!plan.title && !plan.summary && plan.features.length === 0) return null;
  return plan;
}

function sandboxShortLabel(status: SandboxRunStatus | null): string {
  if (!status) return "沙箱未执行";
  if (status === "ok") return "沙箱通过";
  if (status === "qa_failed") return "交互 QA 未通过";
  if (status === "runtime_error") return "沙箱发现错误";
  if (status === "timeout") return "沙箱超时";
  if (status === "unavailable") return "沙箱不可用";
  return "沙箱未执行";
}

function readSandboxRun(value: unknown): SandboxRun | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.id !== "string" ||
    typeof data.projectId !== "string" ||
    typeof data.versionId !== "string" ||
    typeof data.trigger !== "string" ||
    typeof data.createdAt !== "number" ||
    !["generate", "restore", "publish"].includes(data.trigger) ||
    ![
      "ok",
      "qa_failed",
      "runtime_error",
      "timeout",
      "unavailable",
      "skipped",
    ].includes(String(data.status))
  ) {
    return null;
  }
  const list = (input: unknown) =>
    Array.isArray(input)
      ? input
          .filter((item): item is string => typeof item === "string")
          .slice(0, 8)
      : [];
  const interactionList = (input: unknown): SandboxInteraction[] =>
    Array.isArray(input)
      ? input.slice(0, 6).flatMap((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            return [];
          }
          const raw = item as Record<string, unknown>;
          const status =
            raw.status === "passed" ||
            raw.status === "failed" ||
            raw.status === "skipped"
              ? raw.status
              : "failed";
          const steps = Array.isArray(raw.steps)
            ? raw.steps.slice(0, 10).flatMap((rawStep) => {
                if (
                  !rawStep ||
                  typeof rawStep !== "object" ||
                  Array.isArray(rawStep)
                ) {
                  return [];
                }
                const step = rawStep as Record<string, unknown>;
                return [
                  {
                    action: typeof step.action === "string" ? step.action : "",
                    ok: step.ok === true,
                    detail: typeof step.detail === "string" ? step.detail : "",
                    durationMs:
                      typeof step.durationMs === "number" ? step.durationMs : 0,
                  },
                ];
              })
            : [];
          return [
            {
              name:
                typeof raw.name === "string"
                  ? raw.name
                  : `检查 ${interactionList.length + 1}`,
              status,
              durationMs:
                typeof raw.durationMs === "number" ? raw.durationMs : 0,
              steps,
            },
          ];
        })
      : [];
  return {
    id: data.id,
    projectId: data.projectId,
    versionId: data.versionId,
    trigger: data.trigger as SandboxRun["trigger"],
    createdAt: data.createdAt,
    status: data.status as SandboxRunStatus,
    ok: data.ok === true,
    errors: list(data.errors),
    consoleErrors: list(data.consoleErrors),
    blockedRequests:
      typeof data.blockedRequests === "number" ? data.blockedRequests : 0,
    durationMs: typeof data.durationMs === "number" ? data.durationMs : 0,
    title: typeof data.title === "string" ? data.title : "",
    previewText: typeof data.previewText === "string" ? data.previewText : "",
    interactiveElements:
      typeof data.interactiveElements === "number"
        ? data.interactiveElements
        : 0,
    interactions: interactionList(data.interactions),
    screenshotDataUrl:
      typeof data.screenshotDataUrl === "string" &&
      data.screenshotDataUrl.startsWith("data:image/jpeg;base64,")
        ? data.screenshotDataUrl
        : null,
  };
}

function readVersion(value: unknown): VersionSummary | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.id !== "string" ||
    typeof data.number !== "number" ||
    typeof data.prompt !== "string"
  ) {
    return null;
  }
  return {
    id: data.id,
    number: data.number,
    title: typeof data.title === "string" ? data.title : "",
    tagline: typeof data.tagline === "string" ? data.tagline : "",
    summary: typeof data.summary === "string" ? data.summary : "",
    features: Array.isArray(data.features)
      ? data.features.filter((item): item is string => typeof item === "string")
      : [],
    prompt: data.prompt,
    createdAt: typeof data.createdAt === "number" ? data.createdAt : Date.now(),
  };
}

export function Studio({ initial, autostart, maxPromptChars }: StudioProps) {
  const [project, setProject] = useState<ProjectRecord>(initial.project);
  const [versions, setVersions] = useState<VersionSummary[]>(initial.versions);
  const [displayedVersionId, setDisplayedVersionId] = useState<string | null>(
    initial.currentVersionId,
  );
  const [live, setLive] = useState<LiveGeneration | null>(null);
  const [view, setView] = useState<PreviewView>("preview");
  const [mobileTab, setMobileTab] = useState<"chat" | "preview">("chat");
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [versionError, setVersionError] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [sandbox, setSandbox] = useState<SandboxRun | null>(
    initial.latestSandbox ?? null,
  );
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [codeState, setCodeState] = useState<
    PreviewCodeState & { versionId?: string }
  >({ loading: false });
  const [codeReloadNonce, setCodeReloadNonce] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const activeRunRef = useRef<{
    controller: AbortController;
    stoppedByUser: boolean;
  } | null>(null);
  const startedRef = useRef(false);
  const projectRef = useRef(project);
  const codeCacheRef = useRef(new Map<string, ProjectFile[]>());
  const unmountAbortTimer = useRef<number | null>(null);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  useEffect(() => {
    if (unmountAbortTimer.current) {
      window.clearTimeout(unmountAbortTimer.current);
      unmountAbortTimer.current = null;
    }
    return () => {
      // Deferred so React StrictMode's simulated unmount does not abort a
      // generation that just started on mount.
      unmountAbortTimer.current = window.setTimeout(() => {
        activeRunRef.current?.controller.abort();
      }, 0);
    };
  }, []);

  useEffect(() => {
    async function flushStorage(entries: Array<[string, string]>) {
      try {
        await fetch(`/api/projects/${projectRef.current.id}/storage`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries }),
          cache: "no-store",
        });
      } catch {
        // A preview write failing should not break the editing session.
      }
    }

    const queue: {
      pending: Array<[string, string]> | null;
      saving: boolean;
    } = { pending: null, saving: false };

    async function flush() {
      if (queue.saving || !queue.pending) return;
      const entries = queue.pending;
      queue.pending = null;
      queue.saving = true;
      try {
        await flushStorage(entries);
      } finally {
        queue.saving = false;
        if (queue.pending) void flush();
      }
    }

    function onMessage(event: MessageEvent) {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as {
        source?: string;
        type?: string;
        message?: unknown;
        entries?: unknown;
      } | null;
      if (!data || data.source !== "molecule-runtime") return;

      if (data.type === "runtime-error" && typeof data.message === "string") {
        const message = data.message.trim().slice(0, 600);
        if (!message) return;
        setPreviewErrors((previous) => {
          if (previous.includes(message)) return previous;
          return [...previous, message].slice(-3);
        });
        return;
      }

      if (data.type === "storage" && Array.isArray(data.entries)) {
        const entries: Array<[string, string]> = [];
        for (const item of data.entries) {
          if (!Array.isArray(item) || item.length !== 2) return;
          const [key, value] = item;
          if (
            typeof key !== "string" ||
            typeof value !== "string" ||
            key.length === 0 ||
            key.length > MAX_STORAGE_KEY_CHARS ||
            value.length > MAX_STORAGE_VALUE_CHARS
          ) {
            return;
          }
          entries.push([key, value]);
          if (entries.length > MAX_STORAGE_ENTRIES) return;
        }
        queue.pending = entries;
        void flush();
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const runGeneration = useCallback(async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (prompt.length < 2) return;
    if (activeRunRef.current) return;

    const projectId = projectRef.current.id;
    const controller = new AbortController();
    activeRunRef.current = { controller, stoppedByUser: false };
    const isEdit = projectRef.current.currentVersionId !== null;

    setPreviewErrors([]);
    setSandbox(null);
    setMobileTab("chat");
    setLive({
      prompt,
      status: "running",
      steps: { plan: "running", code: "idle", validate: "idle", sandbox: "idle" },
      codeTail: "",
      codeChars: 0,
      isEdit,
      startedAt: Date.now(),
    });

    let finished = false;

    try {
      const response = await fetch(`/api/projects/${projectId}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(data?.error ?? "生成请求失败，请稍后再试。");
      }
      if (!response.body) {
        throw new Error("浏览器不支持流式响应，请更新浏览器后再试。");
      }

      await readSseStream(response.body, (event) => {
        const data = event.data as Record<string, unknown> | null;
        if (!data) return;

        if (event.event === "step") {
          const step = data.step;
          const status = data.status;
          if (!isStepName(step) || !isStepStatus(status)) return;

          if (step === "plan" && status === "done") {
            const plan = readPlan(data.plan);
            setLive((previous) =>
              previous
                ? {
                    ...previous,
                    steps: { ...previous.steps, plan: "done" },
                    plan: plan ?? previous.plan,
                  }
                : previous,
            );
            if (plan?.title) {
              setProject((previous) => ({
                ...previous,
                title: plan.title || previous.title,
                tagline: plan.tagline || previous.tagline,
              }));
            }
            return;
          }

          setLive((previous) =>
            previous
              ? { ...previous, steps: { ...previous.steps, [step]: status } }
              : previous,
          );
          return;
        }

        if (event.event === "delta") {
          const text = typeof data.text === "string" ? data.text : "";
          if (!text) return;
          setLive((previous) =>
            previous
              ? {
                  ...previous,
                  codeTail: (previous.codeTail + text).slice(-1400),
                  codeChars: previous.codeChars + text.length,
                }
              : previous,
          );
          return;
        }

        if (event.event === "done") {
          finished = true;
          const version = readVersion(data.version);
          if (!version) {
            setLive((previous) =>
              previous
                ? {
                    ...previous,
                    status: "error",
                    error: "生成完成，但返回的数据不完整，请重试。",
                    steps: settleRunningSteps(previous.steps, "error"),
                  }
                : previous,
            );
            return;
          }

          const projectTitle =
            typeof data.projectTitle === "string" ? data.projectTitle : "";
          const projectTagline =
            typeof data.projectTagline === "string" ? data.projectTagline : "";

          setVersions((previous) =>
            previous.some((item) => item.id === version.id)
              ? previous
              : [...previous, version],
          );
          setProject((previous) => ({
            ...previous,
            title: projectTitle || previous.title,
            tagline: projectTagline || previous.tagline,
            currentVersionId: version.id,
            updatedAt: version.createdAt,
          }));
          setDisplayedVersionId(version.id);
          setSandbox(readSandboxRun(data.sandbox));
          setLive(null);
          setPreviewErrors([]);
          setView("preview");
          setMobileTab("preview");
          return;
        }

        if (event.event === "error") {
          finished = true;
          const message =
            typeof data.message === "string"
              ? data.message
              : "生成失败了，请稍后再试。";
          setLive((previous) =>
            previous
              ? {
                  ...previous,
                  status: "error",
                  error: message,
                  steps: settleRunningSteps(previous.steps, "error"),
                }
              : previous,
          );
        }
      });

      if (!finished) {
        setLive((previous) =>
          previous
            ? {
                ...previous,
                status: "error",
                error: "生成连接中断了，请重试。",
                steps: settleRunningSteps(previous.steps, "error"),
              }
            : previous,
        );
      }
    } catch (error) {
      if (finished) return;
      if (controller.signal.aborted) {
        if (activeRunRef.current?.stoppedByUser) {
          setLive((previous) =>
            previous
              ? {
                  ...previous,
                  status: "stopped",
                  error: undefined,
                  steps: settleRunningSteps(previous.steps, "stopped"),
                }
              : previous,
          );
        }
        return;
      }

      const rawMessage =
        error instanceof Error ? error.message.trim() : "";
      const message =
        !rawMessage ||
        /failed to fetch|fetch failed|network|load failed/i.test(rawMessage)
          ? "网络出了点问题，请稍后再试。"
          : rawMessage;
      setLive((previous) =>
        previous
          ? {
              ...previous,
              status: "error",
              error: message,
              steps: settleRunningSteps(previous.steps, "error"),
            }
          : previous,
      );
    } finally {
      if (activeRunRef.current?.controller === controller) {
        activeRunRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    if (!autostart || startedRef.current) return;
    startedRef.current = true;

    const url = new URL(window.location.href);
    url.searchParams.delete("autostart");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );

    if (initial.versions.length > 0) return;
    void runGeneration(initial.project.initialPrompt);
  }, [autostart, initial.project.initialPrompt, initial.versions.length, runGeneration]);

  useEffect(() => {
    if (view !== "code" || !displayedVersionId) return;
    const cached = codeCacheRef.current.get(displayedVersionId);
    if (cached !== undefined) {
      setCodeState({
        versionId: displayedVersionId,
        files: cached,
        loading: false,
      });
      return;
    }

    let cancelled = false;
    setCodeState({ versionId: displayedVersionId, loading: true });

    fetch(`/api/projects/${project.id}/versions/${displayedVersionId}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | {
              version?: { html?: string; files?: ProjectFile[] };
              error?: string;
            }
          | null;
        if (
          !response.ok ||
          (!Array.isArray(data?.version?.files) &&
            typeof data?.version?.html !== "string")
        ) {
          throw new Error(data?.error ?? "加载代码失败，请稍后再试。");
        }
        const files =
          Array.isArray(data.version.files) && data.version.files.length > 0
            ? data.version.files
            : [
                {
                  path: "index.html",
                  content:
                    typeof data.version.html === "string"
                      ? data.version.html
                      : "",
                },
              ];
        return files;
      })
      .then((files) => {
        codeCacheRef.current.set(displayedVersionId, files);
        if (!cancelled) {
          setCodeState({
            versionId: displayedVersionId,
            files,
            loading: false,
          });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCodeState({
            versionId: displayedVersionId,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "加载代码失败，请稍后再试。",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [view, displayedVersionId, project.id, codeReloadNonce]);

  const busy = live?.status === "running";
  const displayedVersion = displayedVersionId
    ? versions.find((version) => version.id === displayedVersionId) ?? null
    : null;
  const currentVersion = project.currentVersionId
    ? versions.find((version) => version.id === project.currentVersionId) ??
      null
    : null;
  const viewingHistory = Boolean(
    displayedVersionId &&
      project.currentVersionId &&
      displayedVersionId !== project.currentVersionId,
  );
  const codeForDisplayed: PreviewCodeState =
    displayedVersionId && codeState.versionId === displayedVersionId
      ? codeState
      : { loading: true };

  function handleStop() {
    const run = activeRunRef.current;
    if (!run) return;
    run.stoppedByUser = true;
    run.controller.abort();
    setLive((previous) =>
      previous
        ? {
            ...previous,
            status: "stopped",
            error: undefined,
            steps: settleRunningSteps(previous.steps, "stopped"),
          }
        : previous,
    );
  }

  async function handleRestore(versionId: string) {
    if (busy || restoringId) return;
    setRestoringId(versionId);
    setVersionError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | ProjectDetail
        | { error?: string }
        | null;
      if (!response.ok || !data || !("project" in data)) {
        throw new Error(
          (data as { error?: string } | null)?.error ?? "切换版本失败，请稍后再试。",
        );
      }
      const detail = data as ProjectDetail;
      setProject(detail.project);
      setVersions(detail.versions);
      setSandbox(detail.latestSandbox ?? null);
      setDisplayedVersionId(detail.currentVersionId ?? versionId);
      setPreviewErrors([]);
      setView("preview");
      setMobileTab("preview");
      setHistoryOpen(false);
    } catch (error) {
      setVersionError(
        error instanceof Error ? error.message : "切换版本失败，请稍后再试。",
      );
    } finally {
      setRestoringId(null);
    }
  }

  async function handlePublish() {
    if (shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish" }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | { project?: ProjectRecord; sandbox?: unknown; error?: string }
        | null;
      if (!response.ok || !data?.project) {
        throw new Error(data?.error ?? "发布失败，请稍后再试。");
      }
      setProject(data.project);
      const publishSandbox = readSandboxRun(data.sandbox);
      if (publishSandbox) setSandbox(publishSandbox);
    } catch (error) {
      setShareError(
        error instanceof Error ? error.message : "发布失败，请稍后再试。",
      );
    } finally {
      setShareBusy(false);
    }
  }

  async function handleUnpublish() {
    if (shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unpublish" }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | { project?: ProjectRecord; error?: string }
        | null;
      if (!response.ok || !data?.project) {
        throw new Error(data?.error ?? "取消发布失败，请稍后再试。");
      }
      setProject(data.project);
    } catch (error) {
      setShareError(
        error instanceof Error ? error.message : "取消发布失败，请稍后再试。",
      );
    } finally {
      setShareBusy(false);
    }
  }

  async function handleSetSharedWrites(enabled: boolean) {
    if (shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "settings", sharedWrites: enabled }),
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | { project?: ProjectRecord; error?: string }
        | null;
      if (!response.ok || !data?.project) {
        throw new Error(data?.error ?? "更新共享数据设置失败，请稍后再试。");
      }
      setProject(data.project);
    } catch (error) {
      setShareError(
        error instanceof Error
          ? error.message
          : "更新共享数据设置失败，请稍后再试。",
      );
    } finally {
      setShareBusy(false);
    }
  }

  function handleFixError(message: string) {
    if (busy) return;
    setPreviewErrors([]);
    void runGeneration(`预览时出现了以下运行时错误，请修复：${message}`);
  }

  function previewVersion(versionId: string) {
    setDisplayedVersionId(versionId);
    setPreviewErrors([]);
    setView("preview");
    setMobileTab("preview");
    setHistoryOpen(false);
    setVersionError(null);
  }

  function openHistory() {
    setShareOpen(false);
    setShareError(null);
    setVersionError(null);
    setHistoryOpen(true);
  }

  function openShare() {
    setHistoryOpen(false);
    setVersionError(null);
    setShareError(null);
    setShareOpen(true);
  }

  function retryCode() {
    if (!displayedVersionId) return;
    codeCacheRef.current.delete(displayedVersionId);
    setCodeReloadNonce((value) => value + 1);
  }

  const currentSandbox =
    sandbox && displayedVersionId && sandbox.versionId === displayedVersionId
      ? sandbox
      : null;

  const statusText = busy
    ? "智能体正在工作…"
    : versions.length === 0
      ? "等待生成"
      : project.publishedVersionId &&
          project.publishedVersionId === project.currentVersionId
        ? "已发布 · 已自动保存"
        : "已自动保存";

  const chatDisplay = mobileTab === "chat" ? "flex" : "hidden lg:flex";
  const previewDisplay = mobileTab === "preview" ? "flex" : "hidden lg:flex";
  const initialDraft =
    initial.versions.length === 0 && !autostart
      ? initial.project.initialPrompt
      : "";

  const sandboxTone =
    currentSandbox?.status === "ok"
      ? "text-lime-ink"
      : currentSandbox && currentSandbox.status !== "skipped"
        ? "text-accent"
        : "text-muted";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-ink/[0.08] bg-paper px-3 sm:h-16 sm:px-5">
        <div className="hidden sm:block">
          <Logo />
        </div>
        <div className="sm:hidden">
          <Logo showWordmark={false} />
        </div>
        <div className="mx-0.5 hidden h-5 w-px bg-ink/10 sm:block" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[13px] font-semibold tracking-[-0.01em] sm:text-[14px]">
            {project.title}
          </h1>
          <p className="mt-0.5 hidden items-center gap-1.5 text-[10px] text-muted sm:flex">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                busy
                  ? "animate-pulse bg-accent"
                  : versions.length > 0
                    ? "bg-lime"
                    : "bg-faint",
              )}
            />
            {statusText}
            {versions.length > 0 ? (
              <span className="text-faint">
                · {sandboxShortLabel(currentSandbox?.status ?? null)}
              </span>
            ) : null}
          </p>
        </div>

        {versions.length > 0 ? (
          <button
            type="button"
            onClick={() => setSandboxOpen(true)}
            aria-label="查看后端执行沙箱报告"
            title={
              currentSandbox
                ? `后端沙箱：${sandboxShortLabel(currentSandbox.status)}`
                : "后端沙箱：暂无记录"
            }
            className={cn(
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition hover:bg-ink/[0.06]",
              sandboxTone,
            )}
          >
            {currentSandbox?.status === "ok" ? (
              <ShieldCheck className="h-4 w-4" />
            ) : currentSandbox?.status === "unavailable" ? (
              <ShieldX className="h-4 w-4" />
            ) : currentSandbox?.status === "qa_failed" ||
              currentSandbox?.status === "runtime_error" ||
              currentSandbox?.status === "timeout" ? (
              <ShieldAlert className="h-4 w-4" />
            ) : (
              <Shield className="h-4 w-4" />
            )}
          </button>
        ) : null}

        <button
          type="button"
          onClick={openHistory}
          aria-label="查看版本历史"
          title="版本历史"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-ink/[0.12] bg-surface px-3 text-[11.5px] font-medium text-ink/70 transition hover:border-ink/25 hover:text-ink"
        >
          <History className="h-3.5 w-3.5" />
          <span>
            {displayedVersion
              ? `v${displayedVersion.number}`
              : currentVersion
                ? `v${currentVersion.number}`
                : "v–"}
          </span>
        </button>

        {displayedVersionId ? (
          <a
            href={`/api/projects/${project.id}/export?v=${encodeURIComponent(displayedVersionId)}`}
            aria-label="导出当前版本的 HTML"
            title="导出 HTML"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-ink/[0.06] hover:text-ink"
          >
            <Download className="h-4 w-4" />
          </a>
        ) : null}

        <button
          type="button"
          onClick={openShare}
          aria-label="分享与发布"
          title="分享与发布"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-medium text-paper transition hover:bg-accent"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">分享</span>
        </button>
      </header>

      <div className="flex shrink-0 items-center gap-1 border-b border-ink/[0.08] bg-paper px-3 py-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          aria-label="打开聊天"
          aria-pressed={mobileTab === "chat"}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[12px] transition",
            mobileTab === "chat"
              ? "bg-ink text-paper"
              : "text-muted hover:bg-ink/[0.04] hover:text-ink",
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          创作
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("preview")}
          aria-label="打开预览"
          aria-pressed={mobileTab === "preview"}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[12px] transition",
            mobileTab === "preview"
              ? "bg-ink text-paper"
              : "text-muted hover:bg-ink/[0.04] hover:text-ink",
          )}
        >
          <Eye className="h-3.5 w-3.5" />
          预览
          {busy ? (
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
          ) : null}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <ChatPanel
          className={cn(chatDisplay, "flex-1 lg:w-[420px] lg:flex-none xl:w-[464px]")}
          versions={versions}
          live={live}
          busy={busy}
          viewingHistory={viewingHistory}
          displayedVersionId={displayedVersionId}
          displayedVersionNumber={displayedVersion?.number ?? null}
          currentVersionId={project.currentVersionId}
          initialDraft={initialDraft}
          maxPromptChars={maxPromptChars}
          restoringId={restoringId}
          restoreError={versionError}
          onSend={runGeneration}
          onStop={handleStop}
          onRestore={handleRestore}
        />

        <PreviewPanel
          className={cn(previewDisplay, "flex-1")}
          project={project}
          displayedVersion={displayedVersion}
          displayedVersionId={displayedVersionId}
          view={view}
          onViewChange={setView}
          iframeRef={iframeRef}
          busy={busy}
          code={codeForDisplayed}
          onRetryCode={retryCode}
          previewErrors={previewErrors}
          onDismissError={() => setPreviewErrors([])}
          onFixError={handleFixError}
          canAutoFix={!busy && !viewingHistory && Boolean(displayedVersionId)}
        />
      </div>

      <VersionDialog
        open={historyOpen}
        onClose={() => {
          setHistoryOpen(false);
          setVersionError(null);
        }}
        versions={versions}
        currentVersionId={project.currentVersionId}
        displayedVersionId={displayedVersionId}
        publishedVersionId={project.publishedVersionId}
        busy={busy}
        restoringId={restoringId}
        error={versionError}
        onPreview={previewVersion}
        onRestore={handleRestore}
      />

      <ShareDialog
        key={shareOpen ? "share-open" : "share-closed"}
        open={shareOpen}
        onClose={() => {
          setShareOpen(false);
          setShareError(null);
        }}
        project={project}
        versions={versions}
        busy={shareBusy}
        error={shareError}
        onPublish={handlePublish}
        onUnpublish={handleUnpublish}
        onSetSharedWrites={handleSetSharedWrites}
      />

      <SandboxDialog
        open={sandboxOpen}
        onClose={() => setSandboxOpen(false)}
        report={currentSandbox}
      />
    </div>
  );
}
