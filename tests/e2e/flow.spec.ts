import {
  expect,
  test,
  type FrameLocator,
  type Page,
} from "@playwright/test";

const previewFrame = (page: Page): FrameLocator =>
  page.frameLocator('iframe[src*="/api/preview/"]');

const shareFrame = (page: Page): FrameLocator =>
  page.frameLocator('iframe[src*="/api/share/"]');

async function expectVersion(page: Page, version: number) {
  await expect(
    page.locator('header button[aria-label="查看版本历史"]'),
  ).toContainText(`v${version}`, { timeout: 30_000 });
}

async function loadHomeHydrated(page: Page) {
  // ProjectsRail fetches /api/projects after hydration; use that as the
  // hydration signal before typing into a controlled textarea.
  const projectsLoaded = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === "/api/projects",
  );
  await page.goto("/");
  await projectsLoaded;
}

test("create, preview, persist, iterate, publish, repair, rollback and share", async ({
  page,
  context,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const prompt =
    "做一个帮我记录每日咖啡因摄入的应用，能添加饮品并查看今日总量。";
  const editPrompt = "把界面变成深色主题并加上导出按钮";

  await test.step("home → create project → auto-start generation", async () => {
    await loadHomeHydrated(page);
    await page.locator("textarea").fill(prompt);
    await page.getByRole("button", { name: "开始构建" }).click();
    await expect(page).toHaveURL(/\/p\/prj_/);
    await expectVersion(page, 1);
    await expect(page.locator("header h1")).toContainText("咖啡因追踪");
    await expect(previewFrame(page).locator("body")).toContainText(
      "咖啡因追踪",
    );
    // The static HTML can be visible before the app's inline script has
    // attached its listeners. Wait for the seeded task (rendered by that
    // script) and for the loading veil to clear before interacting.
    await expect(page.getByText("正在准备预览…")).toHaveCount(0);
    await expect(previewFrame(page).locator("body")).toContainText(
      "给这周定一个清晰的小目标",
    );
  });

  await test.step("preview localStorage is bridged and survives a reload", async () => {
    const preview = previewFrame(page);
    await preview.locator("#input").fill("E2E 持久化任务");
    const storageResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        response.url().endsWith("/storage"),
    );
    await preview.locator("#input").press("Enter");
    expect((await storageResponse).status()).toBe(200);
    await expect(preview.locator("body")).toContainText("E2E 持久化任务");

    await page.getByRole("button", { name: "重新加载预览" }).click();
    await expect(previewFrame(page).locator("body")).toContainText(
      "E2E 持久化任务",
      { timeout: 20_000 },
    );
  });

  await test.step("follow-up edit creates v2 and keeps app data", async () => {
    await page.locator("textarea").fill(editPrompt);
    await page.getByRole("button", { name: "发送" }).click();
    await expectVersion(page, 2);
    await expect(previewFrame(page).locator("body")).toContainText(editPrompt);
    await expect(previewFrame(page).locator("body")).toContainText(
      "E2E 持久化任务",
    );
  });

  await test.step("a full page reload restores the project and current version", async () => {
    await page.reload();
    await expectVersion(page, 2);
    await expect(previewFrame(page).locator("body")).toContainText(editPrompt);
  });

  let shareUrl = "";
  await test.step("publish v2 and open the public share page", async () => {
    await page.getByRole("button", { name: "分享与发布" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "发布 v2" }).click();
    await expect(dialog.getByText("已发布 v2")).toBeVisible();
    shareUrl = await dialog.locator("#share-link").inputValue();
    expect(shareUrl).toContain("/s/");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const sharePage = await context.newPage();
    await sharePage.goto(shareUrl);
    await expect(sharePage).toHaveTitle(/咖啡因追踪/);
    await expect(shareFrame(sharePage).locator("body")).toContainText(
      editPrompt,
    );
  });

  await test.step("runtime error is captured and repaired by the agent", async () => {
    await page.bringToFront();
    const handle = await page
      .locator('iframe[src*="/api/preview/"]')
      .elementHandle();
    expect(handle).not.toBeNull();
    const frame = await handle!.contentFrame();
    expect(frame).not.toBeNull();
    await frame!.evaluate(() => {
      setTimeout(() => {
        throw new Error("E2E_RUNTIME_BOOM");
      }, 0);
    });

    await expect(page.getByText("预览时出现错误")).toBeVisible();
    await expect(page.getByText(/E2E_RUNTIME_BOOM/).first()).toBeVisible();
    await page.getByRole("button", { name: "让 AI 修复" }).click();
    await expectVersion(page, 3);
    await expect(previewFrame(page).locator("body")).toContainText(
      /E2E_RUNTIME_BOOM|运行时错误/,
    );
  });

  await test.step("HTML export downloads the current version", async () => {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "导出当前版本的 HTML" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("molecule-v3.html");
  });

  await test.step("multi-file code view exposes the file bundle and a ZIP export", async () => {
    await page.getByRole("button", { name: "代码", exact: true }).click();
    await expect(page.getByRole("tab", { name: "index.html" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "styles.css" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "app.js" })).toBeVisible();
    await page.getByRole("tab", { name: "styles.css" }).click();
    await expect(page.locator("pre code")).toContainText("--ink");
    const zipDownloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "源码 ZIP" }).click();
    const zipDownload = await zipDownloadPromise;
    expect(zipDownload.suggestedFilename()).toBe("molecule-v3.zip");
    await page.getByRole("button", { name: "预览", exact: true }).click();
    await expect(page.locator('iframe[src*="/api/preview/"]')).toBeVisible();
  });

  await test.step("publishing v3 updates the existing share link", async () => {
    await page.getByRole("button", { name: "分享与发布" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(/当前版本 v3 有更新尚未发布/),
    ).toBeVisible();
    await dialog.getByRole("button", { name: /更新发布到 v3/ }).click();
    await expect(dialog.getByText("已发布 v3")).toBeVisible();
    await page.keyboard.press("Escape");

    const sharePage = context.pages().find((item) => item.url().includes("/s/"));
    expect(sharePage).toBeDefined();
    await sharePage!.reload();
    await expect(shareFrame(sharePage!).locator("body")).toContainText(
      /E2E_RUNTIME_BOOM|运行时错误/,
    );
  });

  await test.step("version history previews and restores v1", async () => {
    await page.getByRole("button", { name: "查看版本历史" }).click();
    const history = page.getByRole("dialog");
    await expect(history.getByText("v1", { exact: true })).toBeVisible();
    await expect(history.getByText("v2", { exact: true })).toBeVisible();
    await expect(history.getByText("v3", { exact: true })).toBeVisible();
    await history
      .getByRole("button", { name: "预览", exact: true })
      .last()
      .click();

    await expect(page.getByText("正在查看历史版本 v1")).toBeVisible();
    await expect(previewFrame(page).locator("body")).toContainText(
      "做一个帮我记录每日咖啡因摄入的应用",
    );
    await expect(previewFrame(page).locator("body")).not.toContainText(
      editPrompt,
    );

    await page.getByRole("button", { name: "设为当前" }).click();
    await expect(page.getByText("正在查看历史版本 v1")).toHaveCount(0);
    await expectVersion(page, 1);
  });

  await test.step("share page CTA prefills the composer on home", async () => {
    const sharePage = context.pages().find((item) => item.url().includes("/s/"));
    expect(sharePage).toBeDefined();
    await sharePage!.bringToFront();
    const projectsLoaded = sharePage!.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/projects",
    );
    await sharePage!.getByRole("link", { name: /用这个想法开始/ }).click();
    await expect(sharePage!).toHaveURL(/\/\?idea=/);
    await projectsLoaded;
    await expect(sharePage!.locator("textarea")).toHaveValue(/咖啡因追踪/);
  });

  await test.step("mobile layout switches between chat and preview", async () => {
    await page.bringToFront();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "打开聊天" })).toBeVisible();
    await page.getByRole("button", { name: "打开聊天" }).click();
    await expect(page.locator("textarea")).toBeVisible();
    await page.getByRole("button", { name: "打开预览" }).click();
    await expect(page.locator('iframe[src*="/api/preview/"]')).toBeVisible();
  });

  await test.step("no unexpected page errors", async () => {
    expect(
      pageErrors.filter((message) => !message.includes("E2E_RUNTIME_BOOM")),
    ).toEqual([]);
  });
});
