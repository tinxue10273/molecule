export const MIN_HTML_CHARS = 120;
export const MAX_HTML_CHARS = 420_000;

export type HtmlValidation = {
  ok: boolean;
  html: string;
  error?: string;
};

/**
 * Models are messy: they wrap code in fences, prepend an explanation, or emit
 * two candidates. Pick the most credible complete document.
 */
export function extractHtml(raw: string): string {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return "";

  const fenced: string[] = [];
  const fenceRe = /```(?:html|HTML)?\s*([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(text)) !== null) {
    const inner = match[1].trim();
    if (/<!doctype html|<html[\s>]/i.test(inner)) fenced.push(inner);
  }
  if (fenced.length > 0) {
    return fenced.reduce((best, current) => (current.length > best.length ? current : best));
  }

  const start = /<!doctype html|<html[\s>]/i.exec(text);
  if (!start) return text;

  const remainder = text.slice(start.index);
  const end = /<\/html>/gi;
  let lastEnd = -1;
  let endMatch: RegExpExecArray | null;
  while ((endMatch = end.exec(remainder)) !== null) {
    lastEnd = endMatch.index + endMatch[0].length;
  }
  return lastEnd > 0 ? remainder.slice(0, lastEnd).trim() : remainder.trim();
}

export function validateGeneratedHtml(raw: string): HtmlValidation {
  let html = extractHtml(raw).trim();
  if (!html) {
    return { ok: false, html: "", error: "模型没有返回可用的 HTML" };
  }

  if (!/^<!doctype html/i.test(html)) {
    if (/^<html[\s>]/i.test(html)) {
      html = `<!DOCTYPE html>\n${html}`;
    } else {
      return { ok: false, html, error: "模型返回的内容不是完整的 HTML 文档" };
    }
  }

  if (!/<html[\s>]/i.test(html) || !/<\/html>\s*$/i.test(html)) {
    return {
      ok: false,
      html,
      error: /<\/html>\s*$/i.test(html)
        ? "模型返回的内容不是完整的 HTML 文档"
        : "生成的代码被截断了，请重试",
    };
  }

  if (html.length < MIN_HTML_CHARS) {
    return { ok: false, html, error: "生成的页面内容过短，请重试" };
  }
  if (html.length > MAX_HTML_CHARS) {
    return { ok: false, html, error: "生成的页面超过了大小限制" };
  }
  if (!/<body[\s>]/i.test(html)) {
    return { ok: false, html, error: "生成的 HTML 缺少 body 内容" };
  }

  return { ok: true, html };
}

export function htmlBytes(html: string): number {
  return new TextEncoder().encode(html).length;
}

export function countLines(html: string): number {
  return html.split("\n").length;
}
