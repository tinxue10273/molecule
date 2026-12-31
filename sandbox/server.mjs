import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { chromium } from "playwright-core";

/**
 * Independent backend execution sandbox.
 *
 * Security model:
 *  - Separate container and Node process from the Molecule web app.
 *  - Holds only SANDBOX_TOKEN; no database, model, or platform credentials.
 *  - Fresh Chromium browser + context for every execution.
 *  - The generated document is served from an intercepted fake origin, while
 *    every other request is aborted and blocked by CSP. Egress is disabled.
 *  - Browser process receives a sanitized environment without secrets.
 *  - Bounded body/HTML sizes, one browser at a time, hard job timeout.
 *
 * This service is deliberately not a general-purpose proxy. It returns only
 * runtime evidence (status, errors, DOM text, screenshot).
 */

const PORT = Number(process.env.PORT || 10000);
const TOKEN = (process.env.SANDBOX_TOKEN || "").trim();
if (!TOKEN) {
  console.error("SANDBOX_TOKEN is required");
  process.exit(1);
}

const MAX_BODY_BYTES = Number(process.env.SANDBOX_MAX_BODY_BYTES || 1_500_000);
const MAX_HTML_CHARS = Number(process.env.SANDBOX_MAX_HTML_CHARS || 500_000);
const JOB_TIMEOUT_MS = Number(process.env.SANDBOX_JOB_TIMEOUT_MS || 15_000);
const PAGE_LOAD_TIMEOUT_MS = Number(
  process.env.SANDBOX_PAGE_LOAD_TIMEOUT_MS || 12_000,
);
const SETTLE_MS = Number(process.env.SANDBOX_SETTLE_MS || 700);
const QUEUE_WAIT_MS = Number(process.env.SANDBOX_QUEUE_WAIT_MS || 30_000);
const MAX_SCREENSHOT_DATA_URL_CHARS = Number(
  process.env.SANDBOX_MAX_SCREENSHOT_DATA_URL_CHARS || 700_000,
);
const MAX_QUEUE = 2;
const MAX_CHECKS = 3;
const MAX_CHECK_STEPS = 8;
const STEP_ACTIONS = new Set([
  "fill",
  "click",
  "wait",
  "expectText",
  "expectVisible",
]);
const ENTRY_URL = "https://sandbox.molecule.invalid/";
const SERVICE_VERSION = "1.0.0";

const SANDBOX_PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src blob:",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const tokenDigest = createHash("sha256").update(TOKEN).digest();

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

class BusyError extends Error {}

function cleanString(value, maxLength = 300) {
  return String(value ?? "")
    .replace(/\0/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isAuthorized(request) {
  const header = request.headers.authorization;
  const bearer =
    typeof header === "string" && header.startsWith("Bearer ")
      ? header.slice(7).trim()
      : "";
  const alt = request.headers["x-sandbox-token"];
  const candidate = bearer || (typeof alt === "string" ? alt.trim() : "");
  if (!candidate) return false;
  const digest = createHash("sha256").update(candidate).digest();
  return digest.length === tokenDigest.length && timingSafeEqual(digest, tokenDigest);
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

async function readBody(request) {
  const declared = Number(request.headers["content-length"] || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new HttpError(413, "请求体过大", "BODY_TOO_LARGE");
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        fail(new HttpError(413, "请求体过大", "BODY_TOO_LARGE"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", (error) => fail(error));
  });
}

/* ------------------------------- browser ------------------------------- */

function browserEnv() {
  const safe = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value !== "string") continue;
    if (/(TOKEN|SECRET|PASSWORD|API_KEY|DATABASE|TURSO|LLM_)/i.test(key)) {
      continue;
    }
    safe[key] = value;
  }
  return safe;
}

function launchOptions() {
  const disableSandbox =
    process.env.SANDBOX_DISABLE_CHROMIUM_SANDBOX === "1";
  const args = [
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--mute-audio",
    "--no-first-run",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-extensions",
    "--hide-scrollbars",
    "--metrics-recording-only",
    "--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,WebRtc,WebRtcHideLocalIpsWithMdns",
    "--force-color-profile=srgb",
  ];
  if (disableSandbox) {
    args.push("--no-sandbox", "--disable-setuid-sandbox");
  }
  return {
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    env: browserEnv(),
    timeout: 20_000,
    chromiumSandbox: !disableSandbox,
    args,
  };
}

let running = 0;
const waiters = [];

function acquireSlot() {
  if (running < 1) {
    running += 1;
    return Promise.resolve(releaseSlot);
  }
  if (waiters.length >= MAX_QUEUE) {
    return Promise.reject(new BusyError());
  }
  return new Promise((resolve, reject) => {
    const waiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        reject(new BusyError());
      }, QUEUE_WAIT_MS),
    };
    waiters.push(waiter);
  });
}

function releaseSlot() {
  const next = waiters.shift();
  if (next) {
    clearTimeout(next.timer);
    next.resolve(releaseSlot);
    return;
  }
  running = Math.max(0, running - 1);
}

function makeTimeoutReport(startedAt, message) {
  return {
    status: "timeout",
    ok: false,
    errors: [message],
    consoleErrors: [],
    blockedRequests: 0,
    durationMs: Date.now() - startedAt,
    title: "",
    previewText: "",
    interactiveElements: 0,
    interactions: [],
    screenshotDataUrl: null,
  };
}

function normalizeChecks(raw) {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new HttpError(400, "checks 必须是数组", "INVALID_CHECKS");
  }
  if (raw.length === 0) return null;
  if (raw.length > MAX_CHECKS) {
    throw new HttpError(400, `最多支持 ${MAX_CHECKS} 条交互检查`, "INVALID_CHECKS");
  }
  return raw.map((check, checkIndex) => {
    if (!check || typeof check !== "object" || Array.isArray(check)) {
      throw new HttpError(400, "交互检查格式不正确", "INVALID_CHECKS");
    }
    const name = cleanString(check.name, 80) || `检查 ${checkIndex + 1}`;
    if (!Array.isArray(check.steps) || check.steps.length === 0) {
      throw new HttpError(400, "交互检查缺少步骤", "INVALID_CHECKS");
    }
    if (check.steps.length > MAX_CHECK_STEPS) {
      throw new HttpError(
        400,
        `每条检查最多 ${MAX_CHECK_STEPS} 步`,
        "INVALID_CHECKS",
      );
    }
    const steps = check.steps.map((step) => {
      if (!step || typeof step !== "object" || Array.isArray(step)) {
        throw new HttpError(400, "交互步骤格式不正确", "INVALID_CHECKS");
      }
      const action = typeof step.action === "string" ? step.action : "";
      if (!STEP_ACTIONS.has(action)) {
        throw new HttpError(400, "不支持的交互动作", "INVALID_CHECKS");
      }
      if (action === "wait") {
        const ms = Number(step.ms);
        if (!Number.isFinite(ms) || ms < 0 || ms > 2000) {
          throw new HttpError(400, "wait 时长必须在 0-2000ms", "INVALID_CHECKS");
        }
        return { action, ms: Math.round(ms) };
      }
      if (action === "expectText") {
        const text = cleanString(step.text, 300);
        if (!text) throw new HttpError(400, "expectText 缺少文本", "INVALID_CHECKS");
        return { action, text };
      }
      const selector = cleanString(step.selector, 200);
      if (!selector) {
        throw new HttpError(400, "交互步骤缺少 selector", "INVALID_CHECKS");
      }
      if (action === "fill") {
        const value = typeof step.value === "string" ? step.value.slice(0, 200) : "";
        if (!value) throw new HttpError(400, "fill 缺少 value", "INVALID_CHECKS");
        return { action, selector, value };
      }
      return { action, selector };
    });
    return { name, steps };
  });
}

async function runCheck(page, check) {
  const startedAt = Date.now();
  const steps = [];
  let status = "passed";
  for (const step of check.steps) {
    const stepStartedAt = Date.now();
    let detail = step.action;
    let ok = true;
    try {
      if (step.action === "fill") {
        detail = `fill ${step.selector} = ${step.value}`;
        await page.locator(step.selector).first().fill(step.value, { timeout: 3000 });
      } else if (step.action === "click") {
        detail = `click ${step.selector}`;
        await page.locator(step.selector).first().click({ timeout: 3000 });
      } else if (step.action === "wait") {
        detail = `wait ${step.ms}ms`;
        await page.waitForTimeout(step.ms);
      } else if (step.action === "expectText") {
        detail = `expectText ${step.text}`;
        const body = await page.locator("body").innerText();
        if (!body.includes(step.text)) {
          throw new Error(`页面没有出现文本：${step.text}`);
        }
      } else if (step.action === "expectVisible") {
        detail = `expectVisible ${step.selector}`;
        const visible = await page.locator(step.selector).first().isVisible();
        if (!visible) throw new Error(`元素不可见：${step.selector}`);
      }
    } catch (error) {
      ok = false;
      status = "failed";
      detail = `${detail}：${cleanString(error instanceof Error ? error.message : error, 200)}`;
      steps.push({ action: step.action, ok, detail, durationMs: Date.now() - stepStartedAt });
      break;
    }
    steps.push({ action: step.action, ok, detail, durationMs: Date.now() - stepStartedAt });
  }
  return {
    name: check.name,
    status,
    durationMs: Date.now() - startedAt,
    steps,
  };
}

/**
 * Best-effort journey when the model did not provide qa.json. Marks one visible
 * text input and a safe primary button with data attributes, fills/clicks,
 * and records what happened. Destructive buttons are excluded by label.
 */
async function runAutoProbe(page) {
  const startedAt = Date.now();
  const candidates = await page.evaluate(() => {
    const visible = (element) => {
      if (!(element instanceof HTMLElement)) return false;
      if (element.hidden || element.getAttribute("aria-hidden") === "true") return false;
      const style = window.getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        (element.offsetWidth > 0 || element.offsetHeight > 0)
      );
    };
    const inputs = Array.from(document.querySelectorAll("input, textarea")).filter(
      (element) =>
        visible(element) &&
        !element.disabled &&
        (element.tagName === "TEXTAREA" ||
          ["text", "search", "email", "number", "url", "tel"].includes(
            (element.getAttribute("type") || "text").toLowerCase(),
          )),
    );
    const buttons = Array.from(
      document.querySelectorAll("button, [role='button'], input[type='submit'], input[type='button']"),
    ).filter((element) => visible(element) && !element.disabled);
    const label = (element) =>
      [
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
        element.getAttribute("id"),
        element.textContent,
        element.getAttribute("value"),
      ]
        .filter(Boolean)
        .join(" ");
    const positive =
      /添加|新增|新建|创建|保存|提交|开始|加入|加一|计算|搜索|send|add|new|create|save|submit|start|search/i;
    const negative =
      /删除|清空|重置|取消|关闭|退出|支付|登录|购买|delete|remove|clear|reset|cancel|close|logout|pay|login|buy/i;
    const button = buttons.find((element) => {
      const text = label(element);
      return !negative.test(text) && (positive.test(text) || element.getAttribute("type") === "submit");
    });
    if (button) button.setAttribute("data-molecule-qa-button", "1");
    const input = inputs[0];
    if (input) input.setAttribute("data-molecule-qa-input", "1");
    return {
      hasInput: Boolean(input),
      hasButton: Boolean(button),
      buttonLabel: button ? label(button).replace(/\s+/g, " ").trim().slice(0, 80) : "",
    };
  });

  const steps = [];
  let status = candidates.hasInput || candidates.hasButton ? "passed" : "skipped";
  if (!candidates.hasInput && !candidates.hasButton) {
    return {
      name: "自动交互探测",
      status,
      durationMs: Date.now() - startedAt,
      steps: [
        {
          action: "scan",
          ok: true,
          detail: "没有找到可安全操作的文本输入或主按钮",
          durationMs: 0,
        },
      ],
    };
  }

  if (candidates.hasInput) {
    const stepStartedAt = Date.now();
    try {
      await page
        .locator('[data-molecule-qa-input="1"]')
        .first()
        .fill("Molecule QA", { timeout: 3000 });
      steps.push({
        action: "fill",
        ok: true,
        detail: "填入测试文本",
        durationMs: Date.now() - stepStartedAt,
      });
    } catch (error) {
      status = "failed";
      steps.push({
        action: "fill",
        ok: false,
        detail: cleanString(error instanceof Error ? error.message : error, 180),
        durationMs: Date.now() - stepStartedAt,
      });
    }
  }

  if (candidates.hasButton) {
    const stepStartedAt = Date.now();
    try {
      await page
        .locator('[data-molecule-qa-button="1"]')
        .first()
        .click({ timeout: 3000 });
      steps.push({
        action: "click",
        ok: true,
        detail: `点击安全按钮${candidates.buttonLabel ? `「${candidates.buttonLabel}」` : ""}`,
        durationMs: Date.now() - stepStartedAt,
      });
      await page.waitForTimeout(250);
    } catch (error) {
      status = "failed";
      steps.push({
        action: "click",
        ok: false,
        detail: cleanString(error instanceof Error ? error.message : error, 180),
        durationMs: Date.now() - stepStartedAt,
      });
    }
  }

  return {
    name: "自动交互探测",
    status,
    durationMs: Date.now() - startedAt,
    steps,
  };
}

async function executeHtml(html, checks) {
  const startedAt = Date.now();
  let browser;
  let context;
  let page;
  let timedOut = false;
  let watchdog;
  let pageCrashed = false;
  let pageErrors = [];
  let consoleErrors = [];
  let blockedRequests = 0;
  let mainDocumentServed = false;
  let watchdogTimer;

  try {
    try {
      browser = await chromium.launch(launchOptions());
    } catch (error) {
      console.error(
        "[sandbox] browser launch failed:",
        cleanString(error instanceof Error ? error.message : error, 300),
      );
      throw new HttpError(
        503,
        "沙箱浏览器启动失败",
        "SANDBOX_BROWSER_UNAVAILABLE",
      );
    }

    watchdog = new Promise((resolve) => {
      watchdogTimer = setTimeout(() => {
        timedOut = true;
        void browser?.close().catch(() => {});
        resolve();
      }, JOB_TIMEOUT_MS);
    });

    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
      colorScheme: "light",
      reducedMotion: "reduce",
      javaScriptEnabled: true,
      serviceWorkers: "block",
      acceptDownloads: false,
      bypassCSP: false,
    });
    context.setDefaultTimeout(8_000);
    page = await context.newPage();

    page.on("dialog", (dialog) => {
      void dialog.dismiss().catch(() => {});
    });
    page.on("crash", () => {
      pageCrashed = true;
    });
    page.on("pageerror", (error) => {
      if (pageErrors.length < 12) {
        pageErrors.push(
          cleanString(
            error instanceof Error ? error.message : String(error),
            300,
          ),
        );
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        const text = message.text();
        // CSP violations are blocked before the route layer, so count them
        // here as well; they are still external network attempts.
        if (/Content Security Policy/i.test(text)) blockedRequests += 1;
        if (consoleErrors.length < 12) {
          consoleErrors.push(cleanString(text, 300));
        }
      }
    });
    context.on("page", (newPage) => {
      if (newPage !== page) {
        blockedRequests += 1;
        void newPage.close().catch(() => {});
      }
    });

    await page.addInitScript(() => {
      const errors = [];
      window.__moleculeSandboxInitErrors = errors;
      window.addEventListener("unhandledrejection", (event) => {
        const message = "unhandledrejection: " + String(event.reason);
        if (errors.length < 15) errors.push(message);
      });
    });

    await context.route("**/*", async (route) => {
      const request = route.request();
      if (
        !mainDocumentServed &&
        request.isNavigationRequest() &&
        request.url() === ENTRY_URL
      ) {
        mainDocumentServed = true;
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": SANDBOX_PAGE_CSP,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
          body: html,
        });
        return;
      }
      blockedRequests += 1;
      await route.abort("blockedbyclient");
    });

    await page.goto(ENTRY_URL, {
      waitUntil: "load",
      timeout: PAGE_LOAD_TIMEOUT_MS,
    });
    if (SETTLE_MS > 0) await page.waitForTimeout(SETTLE_MS);

    if (timedOut) {
      return makeTimeoutReport(
        startedAt,
        "执行超过时间上限，页面可能包含死循环或阻塞脚本",
      );
    }

    const info = await page.evaluate(() => {
      const body = document.body;
      const initErrors = Array.isArray(window.__moleculeSandboxInitErrors)
        ? window.__moleculeSandboxInitErrors.slice(0, 15).map((value) => String(value))
        : [];
      return {
        title: document.title || "",
        previewText: body ? (body.innerText || "").slice(0, 3000) : "",
        interactiveElements: body
          ? body.querySelectorAll(
              "button,input,select,textarea,a[href],[role='button']",
            ).length
          : 0,
        initErrors,
      };
    });

    const allErrors = [...pageErrors, ...(info.initErrors || [])];
    const uniqueErrors = Array.from(new Set(allErrors))
      .map((value) => cleanString(value, 300))
      .filter(Boolean)
      .slice(0, 8);
    let status = pageCrashed || uniqueErrors.length > 0 ? "runtime_error" : "ok";

    const interactions = [];
    if (!pageCrashed) {
      if (Array.isArray(checks) && checks.length > 0) {
        for (const check of checks) {
          if (timedOut) break;
          interactions.push(await runCheck(page, check));
        }
        const explicitFailed = interactions.some((item) => item.status === "failed");
        if (status === "ok" && explicitFailed) status = "qa_failed";
      } else {
        const auto = await runAutoProbe(page);
        if (auto.status !== "skipped") interactions.push(auto);
      }
    }
    if (timedOut) {
      return makeTimeoutReport(
        startedAt,
        "执行超过时间上限，页面可能包含死循环或阻塞脚本",
      );
    }

    let screenshotDataUrl = null;
    if (!pageCrashed) {
      try {
        const buffer = await page.screenshot({
          type: "jpeg",
          quality: 55,
          fullPage: false,
          animations: "disabled",
          timeout: 5_000,
        });
        const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
        if (dataUrl.length <= MAX_SCREENSHOT_DATA_URL_CHARS) {
          screenshotDataUrl = dataUrl;
        }
      } catch {
        // A missing screenshot must not hide the rest of the execution report.
      }
    }

    return {
      status,
      ok: status === "ok",
      errors: uniqueErrors,
      consoleErrors: Array.from(new Set(consoleErrors)).slice(0, 8),
      blockedRequests,
      durationMs: Date.now() - startedAt,
      title: cleanString(info.title, 200),
      previewText: cleanString(info.previewText, 3000),
      interactiveElements: Number(info.interactiveElements) || 0,
      interactions,
      screenshotDataUrl,
    };
  } catch (error) {
    if (timedOut) {
      return makeTimeoutReport(
        startedAt,
        "执行超过时间上限，页面可能包含死循环或阻塞脚本",
      );
    }
    if (error instanceof HttpError) throw error;
    if (
      error instanceof Error &&
      /timeout|timed out|target closed|browser has been closed/i.test(
        error.message,
      )
    ) {
      return makeTimeoutReport(startedAt, "沙箱执行超时或浏览器被终止");
    }
    console.error(
      "[sandbox] execution failed:",
      cleanString(error instanceof Error ? error.message : error, 300),
    );
    return {
      status: "runtime_error",
      ok: false,
      errors: ["沙箱执行失败"],
      consoleErrors: [],
      blockedRequests,
      durationMs: Date.now() - startedAt,
      title: "",
      previewText: "",
      interactiveElements: 0,
      interactions: [],
      screenshotDataUrl: null,
    };
  } finally {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    if (watchdog) await Promise.race([watchdog, new Promise((r) => setTimeout(r, 50))]);
    await Promise.race([
      context?.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
    await Promise.race([
      browser?.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }
}

/* --------------------------------- HTTP --------------------------------- */

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", "http://sandbox.internal");
    if (request.method === "GET" && url.pathname === "/health") {
      sendJson(response, 200, {
        ok: true,
        service: "molecule-sandbox",
        version: SERVICE_VERSION,
        uptimeSeconds: Math.round(process.uptime()),
      });
      return;
    }

    if (request.method !== "POST" || url.pathname !== "/execute") {
      sendJson(response, 404, { error: "not found" });
      return;
    }
    if (!isAuthorized(request)) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }

    const body = await readBody(request);
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      throw new HttpError(400, "请求体不是合法 JSON", "INVALID_JSON");
    }
    const html = input && typeof input.html === "string" ? input.html : "";
    if (!html) {
      throw new HttpError(400, "缺少 html", "MISSING_HTML");
    }
    if (html.length > MAX_HTML_CHARS) {
      throw new HttpError(413, "HTML 过大", "HTML_TOO_LARGE");
    }
    const checks = normalizeChecks(input && input.checks);

    let release;
    try {
      release = await acquireSlot();
    } catch (error) {
      if (error instanceof BusyError) {
        throw new HttpError(503, "沙箱繁忙，请稍后重试", "SANDBOX_BUSY");
      }
      throw error;
    }

    try {
      const report = await executeHtml(html, checks);
      console.log(
        "[sandbox] execute",
        JSON.stringify({
          status: report.status,
          durationMs: report.durationMs,
          errors: report.errors.length,
          blockedRequests: report.blockedRequests,
          interactions: report.interactions.length,
          interactionFailures: report.interactions.filter(
            (item) => item.status === "failed",
          ).length,
        }),
      );
      sendJson(response, 200, report);
    } finally {
      release();
    }
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.status, {
        error: error.message,
        code: error.code,
      });
      return;
    }
    console.error(
      "[sandbox] request failed:",
      cleanString(error instanceof Error ? error.message : error, 300),
    );
    sendJson(response, 500, {
      error: "沙箱内部错误",
      code: "SANDBOX_INTERNAL_ERROR",
    });
  }
});

server.requestTimeout = 120_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 30_000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[sandbox] listening on :${PORT}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
