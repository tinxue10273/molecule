import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

const BASE = "http://127.0.0.1:3100";

type Json = Record<string, unknown>;

function newVisitor(): string {
  return randomBytes(24).toString("base64url");
}

function jsonHeaders(visitor: string, origin: string = BASE): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Origin: origin,
    Cookie: `molecule_vid=${visitor}`,
  };
}

async function createProject(visitor: string, prompt: string): Promise<string> {
  const response = await fetch(`${BASE}/api/projects`, {
    method: "POST",
    headers: jsonHeaders(visitor),
    body: JSON.stringify({ prompt }),
  });
  expect(response.status).toBe(201);
  const data = (await response.json()) as Json;
  const project = data.project as Json | undefined;
  if (!project || typeof project.id !== "string") {
    throw new Error("项目创建响应缺失 id");
  }
  return project.id;
}

async function generate(
  visitor: string,
  projectId: string,
  prompt: string,
): Promise<{ versionId: string; sandboxStatus?: string }> {
  const response = await fetch(`${BASE}/api/projects/${projectId}/generate`, {
    method: "POST",
    headers: jsonHeaders(visitor),
    body: JSON.stringify({ prompt }),
    signal: AbortSignal.timeout(60_000),
  });
  expect(response.status).toBe(200);
  const stream = await response.text();
  const blocks = stream.split("\n\n");
  let done: Json | null = null;
  for (const block of blocks) {
    if (!block.startsWith("event: ")) continue;
    const [eventLine, dataLine] = block.split("\n");
    const event = eventLine.slice("event: ".length).trim();
    if (!dataLine?.startsWith("data: ")) continue;
    const payload = JSON.parse(dataLine.slice("data: ".length)) as Json;
    if (event === "error") {
      throw new Error(`生成失败：${String(payload.message ?? "unknown")}`);
    }
    if (event === "done") done = payload;
  }
  if (!done) throw new Error("生成流没有返回 done 事件");
  const version = done.version as Json | undefined;
  if (!version || typeof version.id !== "string") {
    throw new Error("done 事件缺少 version.id");
  }
  const sandbox = done.sandbox as Json | undefined;
  return {
    versionId: version.id,
    sandboxStatus: typeof sandbox?.status === "string" ? sandbox.status : undefined,
  };
}

test("anonymous visitors cannot read, restore or mutate another visitor's project", async () => {
  const owner = newVisitor();
  const stranger = newVisitor();

  const prompt = "做一个简单的计数器";
  const projectId = await createProject(owner, prompt);
  const { versionId, sandboxStatus } = await generate(owner, projectId, prompt);
  if (sandboxStatus !== undefined) {
    // In this E2E server SANDBOX_URL is intentionally absent, so the report
    // must be explicit about skipping rather than pretending it executed.
    expect(sandboxStatus).toBe("skipped");
  }

  const ownerHeaders = { Cookie: `molecule_vid=${owner}` };
  expect((await fetch(`${BASE}/api/projects/${projectId}`, { headers: ownerHeaders })).status).toBe(200);
  expect(
    (await fetch(`${BASE}/api/preview/${projectId}?v=${versionId}`, { headers: ownerHeaders })).status,
  ).toBe(200);
  expect(
    (await fetch(`${BASE}/api/projects/${projectId}/export?v=${versionId}`, { headers: ownerHeaders })).status,
  ).toBe(200);

  const strangerHeaders = { Cookie: `molecule_vid=${stranger}` };

  expect((await fetch(`${BASE}/api/projects/${projectId}`, { headers: strangerHeaders })).status).toBe(404);
  expect(
    (await fetch(`${BASE}/api/preview/${projectId}?v=${versionId}`, { headers: strangerHeaders })).status,
  ).toBe(404);
  expect(
    (await fetch(`${BASE}/api/projects/${projectId}/versions/${versionId}`, {
      headers: strangerHeaders,
    })).status,
  ).toBe(404);
  expect(
    (await fetch(`${BASE}/api/projects/${projectId}/export?v=${versionId}`, {
      headers: strangerHeaders,
    })).status,
  ).toBe(404);

  const restore = await fetch(`${BASE}/api/projects/${projectId}/restore`, {
    method: "POST",
    headers: jsonHeaders(stranger),
    body: JSON.stringify({ versionId }),
  });
  expect(restore.status).toBe(404);

  const storage = await fetch(`${BASE}/api/projects/${projectId}/storage`, {
    method: "PUT",
    headers: jsonHeaders(stranger),
    body: JSON.stringify({ entries: [["stolen", "true"]] }),
  });
  expect(storage.status).toBe(404);

  const share = await fetch(`${BASE}/api/projects/${projectId}/share`, {
    method: "POST",
    headers: jsonHeaders(stranger),
    body: JSON.stringify({ action: "publish" }),
  });
  expect(share.status).toBe(404);

  // A stranger's failed attempts must not change the owner's state.
  const detail = (await (
    await fetch(`${BASE}/api/projects/${projectId}`, { headers: ownerHeaders })
  ).json()) as Json;
  const project = detail.project as Json;
  expect(project.currentVersionId).toBe(versionId);
  expect(project.publishedVersionId).toBeNull();
  expect(project.shareToken).toBeNull();
});

test("published apps expose a read-only shared backend unless the owner opts in", async ({ page }) => {
  const owner = newVisitor();
  const prompt = "做一个共享清单";
  const projectId = await createProject(owner, prompt);
  await generate(owner, projectId, prompt);

  const ownerHeaders = jsonHeaders(owner);
  const publish = await fetch(`${BASE}/api/projects/${projectId}/share`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ action: "publish" }),
  });
  expect(publish.status).toBe(200);
  const published = (await publish.json()) as Json;
  const token = published.shareToken;
  if (typeof token !== "string") throw new Error("发布响应缺少 shareToken");

  const shareUrl = `${BASE}/api/share/${token}/storage`;
  const storageHeaders = {
    "Content-Type": "application/json",
    Origin: BASE,
  };
  const readOnly = await fetch(shareUrl, {
    method: "PUT",
    headers: storageHeaders,
    body: JSON.stringify({ entries: [["shared", "value"]] }),
  });
  expect(readOnly.status).toBe(403);

  const settings = await fetch(`${BASE}/api/projects/${projectId}/share`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ action: "settings", sharedWrites: true }),
  });
  expect(settings.status).toBe(200);
  const settingsData = (await settings.json()) as Json;
  expect((settingsData.project as Json).sharedWrites).toBe(true);

  const missingOrigin = await fetch(shareUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries: [["shared", "value"]] }),
  });
  expect(missingOrigin.status).toBe(403);

  const write = await fetch(shareUrl, {
    method: "PUT",
    headers: storageHeaders,
    body: JSON.stringify({ entries: [["shared", "from viewer"]] }),
  });
  expect(write.status).toBe(200);

  const sharePreview = await (
    await fetch(`${BASE}/api/share/${token}/preview`)
  ).text();
  expect(sharePreview).toContain("var PERSIST = true;");
  expect(sharePreview).toContain("from viewer");
  const ownerPreview = await (
    await fetch(`${BASE}/api/preview/${projectId}`, {
      headers: { Cookie: `molecule_vid=${owner}` },
    })
  ).text();
  expect(ownerPreview).toContain("from viewer");

  // Browser-level bridge: a share visitor's localStorage change must travel
  // through SharePreview to the shared storage API and survive a reload.
  await page.goto(`${BASE}/s/${token}`);
  const shareFrame = page.frameLocator('iframe[src*="/api/share/"]');
  await shareFrame.locator("body").filter({ hasText: "今日清单" }).waitFor({
    timeout: 20_000,
  });
  await shareFrame.locator("#input").fill("浏览器共享写入");
  const writeResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().endsWith(`/api/share/${token}/storage`),
    { timeout: 20_000 },
  );
  await shareFrame.getByRole("button", { name: "添加" }).click();
  expect((await writeResponse).status()).toBe(200);
  await page.waitForTimeout(400);
  await page.reload();
  const shareFrameAfterReload = page.frameLocator(
    'iframe[src*="/api/share/"]',
  );
  await shareFrameAfterReload
    .locator("body")
    .filter({ hasText: "浏览器共享写入" })
    .waitFor({ timeout: 20_000 });

  const unpublish = await fetch(`${BASE}/api/projects/${projectId}/share`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ action: "unpublish" }),
  });
  expect(unpublish.status).toBe(200);
  const afterUnpublish = await fetch(shareUrl, {
    method: "PUT",
    headers: storageHeaders,
    body: JSON.stringify({ entries: [["shared", "after unpublish"]] }),
  });
  expect(afterUnpublish.status).toBe(404);
});

test("mutating JSON APIs reject missing and cross-origin requests", async () => {
  const visitor = newVisitor();
  const projectId = await createProject(visitor, "做一个简单的清单");

  const missingOrigin = await fetch(`${BASE}/api/projects/${projectId}/restore`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `molecule_vid=${visitor}`,
    },
    body: JSON.stringify({ versionId: "ver_missing" }),
  });
  expect(missingOrigin.status).toBe(403);

  const wrongOrigin = await fetch(`${BASE}/api/projects/${projectId}/restore`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://evil.example",
      Cookie: `molecule_vid=${visitor}`,
    },
    body: JSON.stringify({ versionId: "ver_missing" }),
  });
  expect(wrongOrigin.status).toBe(403);
});
