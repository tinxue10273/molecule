import { describe, expect, it } from "vitest";
import { extractHtml, validateGeneratedHtml } from "@/lib/html";

const filler = "这是一段用于让测试文档超过最小长度限制的正文。".repeat(8);

const doc = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>Demo</title></head>
<body><main><h1>Demo</h1><p>${filler}</p></main></body>
</html>`;

describe("extractHtml", () => {
  it("extracts a fenced html block from prose", () => {
    const raw = `好的，代码如下：\n\n\`\`\`html\n${doc}\n\`\`\`\n\n希望有帮助。`;
    const html = extractHtml(raw);
    expect(html).toContain("<h1>Demo</h1>");
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
  });

  it("picks the largest fenced candidate", () => {
    const tiny = `<!DOCTYPE html><html><head><title>Tiny</title></head><body><p>${"a".repeat(130)}</p></body></html>`;
    const raw = `\`\`\`html\n${tiny}\n\`\`\`\n\n\`\`\`html\n${doc}\n\`\`\``;
    expect(extractHtml(raw)).toContain("Demo");
    expect(extractHtml(raw)).not.toContain("Tiny");
  });

  it("drops prose after the closing html tag", () => {
    const raw = `${doc}\n\n如果还需要修改，请告诉我。`;
    const html = extractHtml(raw);
    expect(html.endsWith("</html>")).toBe(true);
    expect(html).not.toContain("如果还需要修改");
  });

  it("returns plain text untouched so the validator can reject it", () => {
    expect(extractHtml("not html at all")).toBe("not html at all");
  });
});

describe("validateGeneratedHtml", () => {
  it("accepts a complete document", () => {
    const result = validateGeneratedHtml(doc);
    expect(result.ok).toBe(true);
    expect(result.html).toContain("<h1>Demo</h1>");
  });

  it("prepends doctype when the model starts at <html>", () => {
    const raw = doc.replace("<!DOCTYPE html>\n", "");
    const result = validateGeneratedHtml(raw);
    expect(result.ok).toBe(true);
    expect(result.html.startsWith("<!DOCTYPE html>")).toBe(true);
  });

  it("accepts a fenced/prose-wrapped document", () => {
    const raw = `做完啦：\n\n\`\`\`html\n${doc}\n\`\`\``;
    expect(validateGeneratedHtml(raw).ok).toBe(true);
  });

  it("rejects truncated output", () => {
    const raw = doc.slice(0, Math.floor(doc.length * 0.6));
    const result = validateGeneratedHtml(raw);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/截断|完整/);
  });

  it("rejects output that is too short", () => {
    const result = validateGeneratedHtml("<html><body>hi</body></html>");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/过短/);
  });

  it("rejects documents without a body", () => {
    const raw = `<!DOCTYPE html><html><head><title>${"x".repeat(160)}</title></head></html>`;
    const result = validateGeneratedHtml(raw);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/body/);
  });

  it("rejects non-HTML responses", () => {
    const result = validateGeneratedHtml("I cannot help with that.");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/HTML/);
  });

  it("rejects an empty response", () => {
    const result = validateGeneratedHtml("   ");
    expect(result.ok).toBe(false);
  });
});
