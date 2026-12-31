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
    screenshotDataUrl: null,
  };
}

async function executeHtml(html) {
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
    const status = pageCrashed || uniqueErrors.length > 0 ? "runtime_error" : "ok";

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
      const report = await executeHtml(html);
      console.log(
        "[sandbox] execute",
        JSON.stringify({
          status: report.status,
          durationMs: report.durationMs,
          errors: report.errors.length,
          blockedRequests: report.blockedRequests,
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
