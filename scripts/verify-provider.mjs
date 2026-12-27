import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "@playwright/test";
import { startFakeLlmServer } from "../tests/fake-llm/server.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nextBin = path.join(root, "node_modules/next/dist/bin/next");
const APP_PORT = Number(process.env.PROVIDER_APP_PORT || 3200);
const BASE = `http://127.0.0.1:${APP_PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, label, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw new Error(
    `Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`,
  );
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const fake = await startFakeLlmServer({ port: 0 });
  const env = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    LLM_MOCK: "0",
    LLM_API_KEY: "fake-key",
    LLM_BASE_URL: `http://127.0.0.1:${fake.port}/v1`,
    LLM_MODEL: "fake-model",
    LLM_PLAN_MODEL: "fake-model",
    TURSO_DATABASE_URL: "file:./.data/fake-llm.db",
    TURSO_AUTH_TOKEN: "",
    ALLOW_LOCAL_DB: "1",
  };

  let app;
  let appLogs = "";
  let browser;
  try {
    console.log(`[provider] fake OpenAI-compatible server on 127.0.0.1:${fake.port}`);
    console.log("[provider] building production app…");
    const build = spawnSync(process.execPath, [nextBin, "build"], {
      cwd: root,
      env,
      encoding: "utf8",
    });
    if (build.status !== 0) {
      console.error(build.stdout);
      console.error(build.stderr);
      throw new Error("next build failed");
    }

    app = spawn(
      process.execPath,
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(APP_PORT)],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    app.stdout.on("data", (chunk) => {
      appLogs += chunk.toString();
    });
    app.stderr.on("data", (chunk) => {
      appLogs += chunk.toString();
    });

    await waitFor(async () => {
      try {
        const response = await fetch(`${BASE}/api/health`);
        if (!response.ok) return false;
        const data = await response.json();
        return data.ok === true && data.mock === false;
      } catch {
        return false;
      }
    }, "provider-mode app health", 60000);
    console.log(`[provider] app running at ${BASE} (mock=false)`);

    browser = await chromium.launch({
      channel: process.env.PW_CHANNEL || "chrome",
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const projectsLoaded = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/projects",
    );
    await page.goto(`${BASE}/`);
    await projectsLoaded;

    await page
      .locator("textarea")
      .fill("做一个帮我记录每日咖啡因摄入的应用，能添加饮品并查看今日总量。");
    await page.getByRole("button", { name: "开始构建" }).click();
    await page.waitForFunction(() => location.pathname.startsWith("/p/"));

    await waitFor(
      async () =>
        (await page.evaluate(
          () =>
            document
              .querySelector('header button[aria-label="查看版本历史"]')
              ?.textContent?.trim() ?? "",
        )) === "v1",
      "v1",
    );
    await waitFor(
      async () => (await page.locator("header h1").innerText()).includes("咖啡因追踪"),
      "planner title",
    );
    assert(
      fake.stats.planCalls >= 1 && fake.stats.codeCalls >= 1,
      `expected plan + code calls after v1, got ${JSON.stringify(fake.stats)}`,
    );

    const preview = page.frameLocator('iframe[src*="/api/preview/"]');
    await preview.locator("body").waitFor({ timeout: 20000 });
    await waitFor(
      async () =>
        (await preview.locator("body").innerText().catch(() => "")).includes(
          "咖啡因追踪",
        ),
      "provider preview content",
    );
    await waitFor(
      async () => (await page.getByText("正在准备预览…").count()) === 0,
      "provider preview loading veil",
    );
    await waitFor(
      async () =>
        (await preview.locator("#list").innerText().catch(() => "")).includes(
          "美式",
        ),
      "provider app initial script render",
    );
    console.log(
      `[provider] v1 generated via plan + streaming code (planCalls=${fake.stats.planCalls}, codeCalls=${fake.stats.codeCalls})`,
    );

    await preview.locator("#drink").fill("测试咖啡");
    const storageResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        response.url().endsWith("/storage"),
    );
    await preview.locator("#drink").press("Enter");
    const storage = await storageResponse;
    assert(storage.status() === 200, `storage PUT returned ${storage.status()}`);
    await waitFor(
      async () =>
        (await preview.locator("#list").innerText().catch(() => "")).includes(
          "测试咖啡",
        ),
      "provider app storage write",
    );

    // A full page reload makes sure the data came from the server, not just
    // from the iframe's in-memory Map.
    await page.reload();
    const previewAfterReload = page.frameLocator('iframe[src*="/api/preview/"]');
    await previewAfterReload.locator("body").waitFor({ timeout: 20000 });
    await waitFor(
      async () =>
        (
          await previewAfterReload.locator("body").innerText().catch(() => "")
        ).includes("测试咖啡"),
      "provider app storage after full reload",
    );
    console.log("[provider] localStorage bridge persisted data across a full reload");

    await page.locator("textarea").fill("把界面换成深色主题");
    await page.getByRole("button", { name: "发送" }).click();
    await waitFor(
      async () =>
        (await page.evaluate(
          () =>
            document
              .querySelector('header button[aria-label="查看版本历史"]')
              ?.textContent?.trim() ?? "",
        )) === "v2",
      "v2",
    );
    await waitFor(
      async () =>
        (await previewAfterReload.locator("body").innerText().catch(() => "")).includes(
          "已更新",
        ),
      "edited provider preview",
    );
    assert(
      fake.stats.planCalls >= 2 && fake.stats.codeCalls >= 2,
      `expected second plan + code calls after edit, got ${JSON.stringify(fake.stats)}`,
    );
    console.log(
      `[provider] v2 generated via edit path (planCalls=${fake.stats.planCalls}, codeCalls=${fake.stats.codeCalls})`,
    );

    const unexpected = pageErrors.filter(
      (message) => !message.includes("E2E_RUNTIME_BOOM"),
    );
    assert(
      unexpected.length === 0,
      `unexpected page errors: ${unexpected.join(" | ")}`,
    );
    console.log(
      "[provider] ✓ OpenAI-compatible planner + streaming builder path verified without a real API key",
    );
  } catch (error) {
    console.error(
      "[provider] failed:",
      error instanceof Error ? error.message : error,
    );
    console.error("[provider] app logs:\n" + appLogs.slice(-4000));
    console.error("[provider] fake stats:", fake.stats);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    if (app && app.exitCode === null) {
      app.kill("SIGTERM");
      await Promise.race([
        new Promise((resolve) => app.once("exit", resolve)),
        sleep(5000),
      ]);
      if (app.exitCode === null) app.kill("SIGKILL");
    }
    await fake.close();
  }
}

await main();
