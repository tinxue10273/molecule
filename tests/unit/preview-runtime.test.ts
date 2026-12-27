import { describe, expect, it } from "vitest";
import { injectPreviewRuntime } from "@/lib/preview-runtime";

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <base href="/">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'">
  <title>Demo</title>
  <script>window.app = 1</script>
</head>
<body><h1>Demo</h1></body>
</html>`;

describe("injectPreviewRuntime", () => {
  it("injects the runtime before app scripts and strips unsafe document tags", () => {
    const result = injectPreviewRuntime(html, { persist: true });
    const runtimeAt = result.indexOf("data-molecule-runtime");
    const appAt = result.indexOf("<script>window.app = 1</script>");

    expect(runtimeAt).toBeGreaterThan(-1);
    expect(appAt).toBeGreaterThan(-1);
    expect(runtimeAt).toBeLessThan(appAt);
    expect(result).not.toContain("<base");
    expect(result).not.toContain("Content-Security-Policy");
    expect(result.startsWith("<!doctype html>")).toBe(true);
  });

  it("embeds initial storage and uses the shared byte limit", () => {
    const result = injectPreviewRuntime(html, {
      initialStorage: { count: "2", theme: "dark" },
      persist: true,
    });
    expect(result).toContain('var INITIAL = {"count":"2","theme":"dark"};');
    expect(result).toContain("var MAX_BYTES = 200000;");
    expect(result).toContain("Array.from(store.entries())");
  });

  it("escapes closing script tags in initial storage", () => {
    const result = injectPreviewRuntime(html, {
      initialStorage: {
        probe: "</script><script>globalThis.__x = 1</script>",
      },
      persist: true,
    });
    expect(result).not.toContain("</script><script>globalThis.__x = 1");
    expect(result).toContain("\\u003c/script\\u003e");
  });

  it("honors the persistence flag", () => {
    expect(injectPreviewRuntime(html, { persist: true })).toContain(
      "var PERSIST = true;",
    );
    expect(injectPreviewRuntime(html, { persist: false })).toContain(
      "var PERSIST = false;",
    );
  });

  it("injects after <html> when no <head> exists", () => {
    const noHead =
      "<!doctype html><html><body><script>app()</script></body></html>";
    const result = injectPreviewRuntime(noHead, { persist: true });
    expect(result.indexOf("data-molecule-runtime")).toBeLessThan(
      result.indexOf("<body>"),
    );
  });

  it("prepends the runtime when there is no html wrapper", () => {
    const fragment = "<div>hello</div>";
    expect(
      injectPreviewRuntime(fragment, { persist: true }).startsWith(
        "<script data-molecule-runtime>",
      ),
    ).toBe(true);
  });
});
