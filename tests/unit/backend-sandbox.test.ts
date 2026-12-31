import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isBackendSandboxConfigured,
  runBackendSandbox,
} from "@/lib/backend-sandbox";

const html = "<!doctype html><html><body><button>Add</button></body></html>";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("backend sandbox client", () => {
  it("is skipped (not faked) when the independent service is not configured", async () => {
    vi.stubEnv("SANDBOX_URL", "");
    vi.stubEnv("SANDBOX_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(isBackendSandboxConfigured()).toBe(false);
    const report = await runBackendSandbox(html);
    expect(report.status).toBe("skipped");
    expect(report.screenshotDataUrl).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts only HTML to /execute with the bearer token and normalizes the report", async () => {
    vi.stubEnv("SANDBOX_URL", "https://sandbox.example");
    vi.stubEnv("SANDBOX_TOKEN", "test-sandbox-token");
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          status: "ok",
          ok: true,
          errors: [],
          consoleErrors: [],
          blockedRequests: 2,
          durationMs: 1234,
          title: "测试应用",
          previewText: "hello",
          interactiveElements: 7,
          screenshotDataUrl: "data:image/jpeg;base64,AAAA",
          // Unexpected fields from a compromised service must not be spread
          // into the trusted report shape.
          injected: "<script>alert(1)</script>",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(isBackendSandboxConfigured()).toBe(true);
    const report = await runBackendSandbox(html);

    expect(report).toMatchObject({
      status: "ok",
      ok: true,
      blockedRequests: 2,
      durationMs: 1234,
      title: "测试应用",
      interactiveElements: 7,
      screenshotDataUrl: "data:image/jpeg;base64,AAAA",
    });
    expect(report).not.toHaveProperty("injected");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://sandbox.example/execute");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-sandbox-token",
    );
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toEqual({ html });
    expect(JSON.stringify(body)).not.toContain("test-sandbox-token");
  });

  it("forwards explicit QA checks and normalizes interaction results", async () => {
    vi.stubEnv("SANDBOX_URL", "https://sandbox.example");
    vi.stubEnv("SANDBOX_TOKEN", "test-sandbox-token");
    const checks = [
      {
        name: "添加",
        steps: [{ action: "click" as const, selector: "#add" }],
      },
    ];
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          status: "qa_failed",
          ok: false,
          errors: [],
          consoleErrors: [],
          interactions: [
            {
              name: "添加",
              status: "failed",
              durationMs: 12,
              steps: [
                {
                  action: "click",
                  ok: false,
                  detail: "click #add",
                  durationMs: 10,
                },
              ],
              extra: "ignored",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const report = await runBackendSandbox(html, checks);
    expect(report.status).toBe("qa_failed");
    expect(report.ok).toBe(false);
    expect(report.interactions).toEqual([
      {
        name: "添加",
        status: "failed",
        durationMs: 12,
        steps: [
          {
            action: "click",
            ok: false,
            detail: "click #add",
            durationMs: 10,
          },
        ],
      },
    ]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({ html, checks });
  });

  it("does not trust an invalid screenshot URL or invalid statuses", async () => {
    vi.stubEnv("SANDBOX_URL", "https://sandbox.example");
    vi.stubEnv("SANDBOX_TOKEN", "test-sandbox-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "made_up",
            ok: true,
            errors: ["boom"].concat(Array(20).fill("x")),
            screenshotDataUrl: "https://evil.example/pixel.png",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const report = await runBackendSandbox(html);
    expect(report.status).toBe("runtime_error");
    expect(report.ok).toBe(false);
    expect(report.screenshotDataUrl).toBeNull();
    expect(report.errors.length).toBeLessThanOrEqual(8);
  });
});
