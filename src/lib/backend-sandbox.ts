import type { QaCheck } from "./qa";
import type {
  SandboxInteraction,
  SandboxInteractionStatus,
  SandboxReport,
  SandboxRunStatus,
} from "./types";

/**
 * Client for the independent backend execution sandbox.
 *
 * The sandbox is an internal service: only HTML is sent, never visitor data,
 * database credentials, or the model API key. Production deployments configure
 * SANDBOX_URL and SANDBOX_TOKEN; local unit/E2E runs without them record a
 * "skipped" report rather than pretending the app was executed.
 */

const REQUEST_TIMEOUT_MS = Number(
  process.env.SANDBOX_REQUEST_TIMEOUT_MS || 60_000,
);
const REQUEST_ATTEMPTS = 3;
const RETRY_DELAY_MS = 2_500;
const MAX_ERRORS = 8;
const MAX_ERROR_CHARS = 300;
const MAX_SCREENSHOT_CHARS = 700_000;

const SKIPPED_REPORT: SandboxReport = {
  status: "skipped",
  ok: false,
  errors: [],
  consoleErrors: [],
  blockedRequests: 0,
  durationMs: 0,
  title: "",
  previewText: "",
  interactiveElements: 0,
  interactions: [],
  screenshotDataUrl: null,
};

function sandboxEndpoint(): { base: string; token: string } | null {
  const base = process.env.SANDBOX_URL?.trim();
  const token = process.env.SANDBOX_TOKEN?.trim();
  if (!base || !token) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { base: url.origin, token };
  } catch {
    return null;
  }
}

export function isBackendSandboxConfigured(): boolean {
  return sandboxEndpoint() !== null;
}

function cleanString(value: unknown, max = MAX_ERROR_CHARS): string {
  return String(value ?? "")
    .replace(/\0/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanString(item))
    .filter(Boolean)
    .slice(0, MAX_ERRORS);
}

function normalizeInteractions(value: unknown): SandboxInteraction[] {
  if (!Array.isArray(value)) return [];
  const interactions: SandboxInteraction[] = [];
  for (const item of value.slice(0, 6)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const data = item as Record<string, unknown>;
    const status = ["passed", "failed", "skipped"].includes(String(data.status))
      ? (data.status as SandboxInteractionStatus)
      : "failed";
    const rawSteps = Array.isArray(data.steps) ? data.steps.slice(0, 10) : [];
    const steps = rawSteps.flatMap((rawStep) => {
      if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) {
        return [];
      }
      const step = rawStep as Record<string, unknown>;
      return [
        {
          action: cleanString(step.action, 40),
          ok: step.ok === true,
          detail: cleanString(step.detail, 300),
          durationMs: Number.isFinite(Number(step.durationMs))
            ? Math.max(0, Math.trunc(Number(step.durationMs)))
            : 0,
        },
      ];
    });
    interactions.push({
      name: cleanString(data.name, 80) || `检查 ${interactions.length + 1}`,
      status,
      durationMs: Number.isFinite(Number(data.durationMs))
        ? Math.max(0, Math.trunc(Number(data.durationMs)))
        : 0,
      steps,
    });
  }
  return interactions;
}

function normalizeReport(raw: unknown): SandboxReport {
  if (!raw || typeof raw !== "object") {
    return {
      ...SKIPPED_REPORT,
      status: "unavailable",
      errors: ["沙箱返回了无法识别的结果"],
    };
  }
  const data = raw as Record<string, unknown>;
  const statuses: SandboxRunStatus[] = [
    "ok",
    "qa_failed",
    "runtime_error",
    "timeout",
    "unavailable",
    "skipped",
  ];
  const status = statuses.includes(data.status as SandboxRunStatus)
    ? (data.status as SandboxRunStatus)
    : "runtime_error";
  const screenshot =
    typeof data.screenshotDataUrl === "string" &&
    data.screenshotDataUrl.startsWith("data:image/jpeg;base64,") &&
    data.screenshotDataUrl.length <= MAX_SCREENSHOT_CHARS
      ? data.screenshotDataUrl
      : null;
  return {
    status,
    ok: status === "ok" && data.ok === true,
    errors: stringList(data.errors),
    consoleErrors: stringList(data.consoleErrors),
    blockedRequests: Number.isFinite(Number(data.blockedRequests))
      ? Math.max(0, Math.trunc(Number(data.blockedRequests)))
      : 0,
    durationMs: Number.isFinite(Number(data.durationMs))
      ? Math.max(0, Math.trunc(Number(data.durationMs)))
      : 0,
    title: cleanString(data.title, 200),
    previewText: cleanString(data.previewText, 3000),
    interactiveElements: Number.isFinite(Number(data.interactiveElements))
      ? Math.max(0, Math.trunc(Number(data.interactiveElements)))
      : 0,
    interactions: normalizeInteractions(data.interactions),
    screenshotDataUrl: screenshot,
  };
}

function unavailableReport(message: string): SandboxReport {
  return {
    ...SKIPPED_REPORT,
    status: "unavailable",
    errors: [message],
  };
}

/**
 * Wake the free-tier sandbox service while the model is planning/building.
 * This is best-effort and intentionally never blocks generation.
 */
export function warmBackendSandbox(): void {
  const config = sandboxEndpoint();
  if (!config) return;
  const timer = setTimeout(() => {
    void fetch(`${config.base}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
  }, 0);
  // Keep the warm-up request from holding a Node process open on shutdown.
  timer.unref?.();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOnce(
  config: { base: string; token: string },
  html: string,
  checks?: QaCheck[] | null,
): Promise<SandboxReport> {
  const payload: Record<string, unknown> = { html };
  if (checks && checks.length > 0) payload.checks = checks;
  const response = await fetch(`${config.base}/execute`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    const error = new Error(`sandbox http ${response.status}`);
    (error as Error & { retryable?: boolean }).retryable = retryable;
    throw error;
  }
  return normalizeReport(await response.json());
}

export async function runBackendSandbox(
  html: string,
  checks?: QaCheck[] | null,
): Promise<SandboxReport> {
  const config = sandboxEndpoint();
  if (!config) {
    // Local tests intentionally run without the independent sandbox service.
    return { ...SKIPPED_REPORT };
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < REQUEST_ATTEMPTS; attempt += 1) {
    try {
      return await fetchOnce(config, html, checks);
    } catch (error) {
      lastError = error;
      const retryable =
        (error as Error & { retryable?: boolean }).retryable !== false;
      if (!retryable || attempt === REQUEST_ATTEMPTS - 1) break;
      await sleep(RETRY_DELAY_MS * (attempt + 1));
    }
  }

  console.error(
    "[backend-sandbox] unavailable:",
    lastError instanceof Error ? lastError.message : String(lastError),
  );
  return unavailableReport("后端执行沙箱暂不可用，本次只完成了浏览器侧预览");
}
