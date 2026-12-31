import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { warmBackendSandbox } from "@/lib/backend-sandbox";
import { getLlmConfig, isLlmConfigured } from "@/lib/env";
import { htmlBytes } from "@/lib/html";
import { LlmError, planApp, streamAppCode } from "@/lib/llm";
import {
  addVersion,
  getCurrentVersion,
  getProjectForVisitor,
  updateProjectMeta,
} from "@/lib/projects";
import { validateGeneratedProject } from "@/lib/project-files";
import { consumeGenerationQuota, requestIp } from "@/lib/quota";
import { runVersionSandbox } from "@/lib/sandbox-runner";
import {
  getVisitorIdFromRequest,
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import type { Plan } from "@/lib/types";
import { firstIssue, generateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 480;

// Render allows long-lived responses; a complex app (e.g. a board game with
// game logic) can take longer than the original 210s Vercel Hobby budget.
const PLAN_TIMEOUT_MS = 45_000;
const CODE_TIMEOUT_MS = 420_000;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = requireJsonSameOrigin(request);
  if (guard) return guard;

  const { id } = await context.params;
  const visitorId = getVisitorIdFromRequest(request);
  if (!visitorId) {
    return jsonError(401, "会话已失效，请回到首页重新开始。");
  }

  try {
    const project = await getProjectForVisitor(id, visitorId);
    if (!project) {
      return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");
    }

    const body = await readJsonBody<unknown>(request);
    const parsed = generateSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));
    const prompt = parsed.data.prompt;

    const config = getLlmConfig();
    if (!isLlmConfigured()) {
      return jsonError(503, "服务端还没有配置模型密钥，暂时无法生成。", "LLM_NOT_CONFIGURED");
    }
    if (!config.mock) {
      const quota = await consumeGenerationQuota({
        visitorId,
        ip: requestIp(request),
      });
      if (!quota.ok) return jsonError(429, quota.message, "QUOTA_EXCEEDED");
    }

    // Wake a sleeping free-tier sandbox while the model plans/builds so the
    // independent execution check is usually warm by the time HTML is ready.
    warmBackendSandbox();

    const current = project.currentVersionId
      ? await getCurrentVersion(id)
      : null;
    const currentPlan: Plan | null = current
      ? {
          title: current.title,
          tagline: current.tagline,
          summary: current.summary,
          features: current.features,
        }
      : null;

    const encoder = new TextEncoder();
    const abortController = new AbortController();
    let cancelled = false;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown): boolean => {
          if (cancelled) return false;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
            return true;
          } catch {
            cancelled = true;
            abortController.abort();
            return false;
          }
        };

        const onAbort = () => {
          cancelled = true;
          abortController.abort();
        };
        request.signal.addEventListener("abort", onAbort);

        const heartbeat = setInterval(() => {
          if (cancelled) return;
          try {
            controller.enqueue(encoder.encode(": ping\n\n"));
          } catch {
            cancelled = true;
            abortController.abort();
          }
        }, 15_000);

        try {
          send("step", { step: "plan", status: "running" });

          let plan: Plan;
          try {
            const planSignal = AbortSignal.any([
              abortController.signal,
              AbortSignal.timeout(PLAN_TIMEOUT_MS),
            ]);
            plan = await planApp({
              prompt,
              existing: currentPlan ?? undefined,
              signal: planSignal,
            });
            if (current) plan = { ...plan, title: current.title };
          } catch (error) {
            if (cancelled) return;
            if (
              error instanceof LlmError &&
              (error.code === "auth" || error.code === "config")
            ) {
              throw error;
            }
            console.error("[generate:plan]", error);
            plan = currentPlan
              ? {
                  ...currentPlan,
                  summary: `根据你的要求更新：${prompt.replace(/\s+/g, " ").slice(0, 200)}`,
                }
              : {
                  title: project.title,
                  tagline: project.tagline,
                  summary: "根据你的描述生成的应用",
                  features: [],
                };
          }

          if (!current) {
            await updateProjectMeta(id, visitorId, plan).catch((error) => {
              console.error("[generate:title]", error);
            });
          }
          send("step", { step: "plan", status: "done", plan });

          send("step", { step: "code", status: "running" });

          let raw = "";
          let finishReason: string | null = null;
          let pending = "";
          let lastFlush = Date.now();

          const flush = () => {
            if (!pending) return;
            const text = pending;
            pending = "";
            lastFlush = Date.now();
            send("delta", { text });
          };

          const codeSignal = AbortSignal.any([
            abortController.signal,
            AbortSignal.timeout(CODE_TIMEOUT_MS),
          ]);

          for await (const event of streamAppCode({
            prompt,
            plan,
            current:
              current && currentPlan
                ? {
                    plan: currentPlan,
                    files: current.files,
                    html: current.html,
                  }
                : undefined,
            signal: codeSignal,
          })) {
            if (cancelled) break;
            if (event.type === "delta") {
              raw += event.text;
              pending += event.text;
              if (pending.length >= 400 || Date.now() - lastFlush >= 80) flush();
            } else {
              finishReason = event.finishReason;
            }
          }
          flush();
          if (cancelled) return;

          send("step", { step: "code", status: "done", chars: raw.length });
          send("step", { step: "validate", status: "running" });

          const validation = validateGeneratedProject(raw);
          if (!validation.ok) {
            send("error", {
              message: validation.error ?? "生成的代码无效，请重试。",
              code: "INVALID_HTML",
            });
            return;
          }
          send("step", {
            step: "validate",
            status: "done",
            bytes: htmlBytes(validation.html),
            files: validation.files.length,
          });

          const finalPlan: Plan = current
            ? { ...plan, title: current.title }
            : plan;
          const result = await addVersion(id, {
            prompt,
            plan: finalPlan,
            html: validation.html,
            files: validation.files,
            model: config.mock ? "mock" : config.model,
          });

          // Execute the untrusted app in the independent backend sandbox.
          // Browser preview remains client-side; this is a separate execution
          // boundary that produces persisted runtime evidence.
          send("step", { step: "sandbox", status: "running" });
          const sandbox = await runVersionSandbox({
            projectId: id,
            versionId: result.version.id,
            trigger: "generate",
            html: validation.html,
            files: validation.files,
          });
          send("step", {
            step: "sandbox",
            status:
              sandbox.status === "ok" || sandbox.status === "skipped"
                ? "done"
                : "error",
          });

          send("done", {
            version: result.version,
            projectTitle: result.project.title,
            projectTagline: result.project.tagline,
            finishReason,
            sandbox,
          });
        } catch (error) {
          if (!cancelled) {
            if (error instanceof LlmError) {
              console.error("[generate:llm]", error.code, error.message);
              send("error", { message: error.message, code: error.code });
            } else {
              console.error("[generate]", error);
              send("error", {
                message: "生成过程中出现了问题，请稍后重试。",
                code: "GENERATION_FAILED",
              });
            }
          }
        } finally {
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", onAbort);
          cancelled = true;
          try {
            controller.close();
          } catch {
            // Stream was already cancelled by the client.
          }
        }
      },
      cancel() {
        cancelled = true;
        abortController.abort();
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return internalError("generate:setup", error);
  }
}
