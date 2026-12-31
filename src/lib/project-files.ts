import { htmlBytes, validateGeneratedHtml } from "./html";
import type { ProjectFile } from "./types";

export const MAX_PROJECT_FILES = 8;
export const MAX_PROJECT_FILE_CHARS = 300_000;
export const MAX_PROJECT_TOTAL_CHARS = 380_000;

const FILE_START =
  /<<<MOLECULE_FILE\s+path\s*=\s*["']([^"'\r\n]+)["']\s*>>>/gi;
const FILE_END = /<<<MOLECULE_END>>>/i;
const ALLOWED_EXTENSION = /\.(html|css|js|json|svg|txt|md)$/i;

export type ProjectFilesValidation = {
  ok: boolean;
  files: ProjectFile[];
  html: string;
  error?: string;
};

function stripFences(value: string): string {
  let text = value.replace(/\r\n/g, "\n").trim();
  const fenced = /^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/.exec(text);
  if (fenced) text = fenced[1].trim();
  return text;
}

function normalizePath(value: string): string | null {
  const raw = value.trim().replace(/\\/g, "/");
  if (!raw || raw.startsWith("/") || raw.length > 80) return null;
  const path = raw.replace(/^\.\/+/, "");
  if (!path || path.split("/").some((part) => part === ".." || part === "." || part === "")) {
    return null;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path)) return null;
  if (!ALLOWED_EXTENSION.test(path)) return null;
  return path;
}

function parseFilesFromMarkers(
  raw: string,
): { ok: boolean; files?: ProjectFile[]; error?: string } {
  const starts = Array.from(raw.matchAll(FILE_START));
  if (starts.length === 0) {
    return { ok: false, error: "没有文件标记" };
  }
  if (starts.length > MAX_PROJECT_FILES) {
    return { ok: false, error: `最多支持 ${MAX_PROJECT_FILES} 个文件` };
  }

  const files: ProjectFile[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const next = starts[index + 1];
    let content = raw.slice(
      (start.index ?? 0) + start[0].length,
      next?.index ?? raw.length,
    );
    const endIndex = content.search(FILE_END);
    if (endIndex >= 0) content = content.slice(0, endIndex);

    const path = normalizePath(start[1]);
    if (!path) {
      return { ok: false, error: `文件路径不合法：${start[1]}` };
    }
    const key = path.toLowerCase();
    if (seen.has(key)) {
      return { ok: false, error: `文件路径重复：${path}` };
    }
    seen.add(key);

    const body = stripFences(content);
    if (!body) {
      return { ok: false, error: `文件 ${path} 内容为空` };
    }
    if (body.length > MAX_PROJECT_FILE_CHARS) {
      return { ok: false, error: `文件 ${path} 超过了大小限制` };
    }
    files.push({ path, content: body });
  }

  if (!files.some((file) => file.path.toLowerCase() === "index.html")) {
    return { ok: false, error: "文件包缺少 index.html" };
  }
  const total = files.reduce((sum, file) => sum + file.content.length, 0);
  if (total > MAX_PROJECT_TOTAL_CHARS) {
    return { ok: false, error: "项目文件总大小超过了限制" };
  }
  return { ok: true, files };
}

function escapeStyleContent(value: string): string {
  return value.replace(/<\/style/gi, "<\\/style");
}

function escapeScriptContent(value: string): string {
  return value.replace(/<\/script/gi, "<\\/script");
}

function localRef(ref: string, files: Map<string, ProjectFile>): ProjectFile | null {
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ref) || ref.startsWith("/")) return null;
  const clean = ref.split(/[?#]/, 1)[0]?.replace(/^\.\/+/, "") ?? "";
  if (!clean) return null;
  return files.get(clean.toLowerCase()) ?? null;
}

/**
 * Rebuild one executable document from a file bundle for the sandboxed
 * preview/sandbox. Only local, known files are inlined; external references
 * stay blocked by the preview CSP.
 */
export function assembleProjectHtml(files: ProjectFile[]): string {
  const byPath = new Map(files.map((file) => [file.path.toLowerCase(), file]));
  const index = byPath.get("index.html");
  if (!index) throw new Error("项目缺少 index.html");
  const used = new Set<string>();
  let html = index.content;

  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) return tag;
    const file = localRef(href, byPath);
    if (!file || !file.path.toLowerCase().endsWith(".css")) return tag;
    used.add(file.path.toLowerCase());
    return `<style data-molecule-file="${file.path}">${escapeStyleContent(file.content)}</style>`;
  });

  html = html.replace(
    /<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (tag, _before: string, src: string) => {
      const file = localRef(src, byPath);
      if (!file || !file.path.toLowerCase().endsWith(".js")) return tag;
      used.add(file.path.toLowerCase());
      return `<script data-molecule-file="${file.path}">${escapeScriptContent(file.content)}</script>`;
    },
  );

  const unusedCss = files.filter(
    (file) =>
      file.path.toLowerCase().endsWith(".css") &&
      !used.has(file.path.toLowerCase()),
  );
  if (unusedCss.length > 0) {
    const styles = unusedCss
      .map(
        (file) =>
          `<style data-molecule-file="${file.path}">${escapeStyleContent(file.content)}</style>`,
      )
      .join("\n");
    html = /<\/head>/i.test(html)
      ? html.replace(/<\/head>/i, `${styles}\n</head>`)
      : `${styles}\n${html}`;
  }

  const unusedJs = files.filter(
    (file) =>
      file.path.toLowerCase().endsWith(".js") &&
      !used.has(file.path.toLowerCase()),
  );
  if (unusedJs.length > 0) {
    const scripts = unusedJs
      .map(
        (file) =>
          `<script data-molecule-file="${file.path}">${escapeScriptContent(file.content)}</script>`,
      )
      .join("\n");
    html = /<\/body>/i.test(html)
      ? html.replace(/<\/body>/i, `${scripts}\n</body>`)
      : `${html}\n${scripts}`;
  }

  return html;
}

/**
 * Existing model output and older versions are single HTML. Split the first
 * plain <style>/<script> blocks into files so those projects also get the
 * multi-file experience; if splitting would be lossy we leave inline code in
 * index.html. The caller always re-assembles before validation/preview.
 */
export function splitHtmlIntoFiles(html: string): ProjectFile[] {
  let index = html;
  const extras: ProjectFile[] = [];

  const style = /<style>\s*([\s\S]*?)<\/style>/i.exec(index);
  if (style && style[1].trim()) {
    index = index.replace(style[0], '<link rel="stylesheet" href="./styles.css">');
    extras.push({ path: "styles.css", content: style[1].trim() });
  }

  const script = /<script>\s*([\s\S]*?)<\/script>/i.exec(index);
  if (script && script[1].trim()) {
    index = index.replace(script[0], '<script src="./app.js"></script>');
    extras.push({ path: "app.js", content: script[1].trim() });
  }

  return [{ path: "index.html", content: index }, ...extras];
}

function singleHtmlFallback(raw: string): ProjectFilesValidation {
  const validation = validateGeneratedHtml(raw);
  if (!validation.ok) {
    return {
      ok: false,
      files: [],
      html: validation.html,
      error: validation.error,
    };
  }
  const files = splitHtmlIntoFiles(validation.html);
  const html = assembleProjectHtml(files);
  const reassembled = validateGeneratedHtml(html);
  if (!reassembled.ok) {
    return {
      ok: false,
      files,
      html,
      error: reassembled.error,
    };
  }
  return { ok: true, files, html: reassembled.html };
}

/**
 * Validate raw model output as either an explicit file bundle (markers) or a
 * legacy single HTML document. Returns both the canonical files and the
 * executable HTML used by preview/share/sandbox.
 */
export function validateGeneratedProject(raw: string): ProjectFilesValidation {
  const parsed = parseFilesFromMarkers(raw);
  if (parsed.error === "没有文件标记") {
    return singleHtmlFallback(raw);
  }
  if (!parsed.ok || !parsed.files) {
    return {
      ok: false,
      files: [],
      html: "",
      error: parsed.error ?? "项目文件无效",
    };
  }

  const files = parsed.files;
  let html: string;
  try {
    html = assembleProjectHtml(files);
  } catch (error) {
    return {
      ok: false,
      files,
      html: "",
      error: error instanceof Error ? error.message : "无法组装项目",
    };
  }
  const validation = validateGeneratedHtml(html);
  if (!validation.ok) {
    return {
      ok: false,
      files,
      html,
      error: validation.error,
    };
  }
  return { ok: true, files, html: validation.html };
}

export function parseStoredFiles(value: unknown, html: string): ProjectFile[] {
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        const files: ProjectFile[] = [];
        for (const item of parsed) {
          if (
            !item ||
            typeof item !== "object" ||
            typeof (item as Record<string, unknown>).path !== "string" ||
            typeof (item as Record<string, unknown>).content !== "string"
          ) {
            return [{ path: "index.html", content: html }];
          }
          const path = normalizePath((item as Record<string, string>).path);
          if (!path) return [{ path: "index.html", content: html }];
          files.push({
            path,
            content: (item as Record<string, string>).content,
          });
        }
        if (files.length > 0) {
          files.sort((a, b) => {
            if (a.path.toLowerCase() === "index.html") return -1;
            if (b.path.toLowerCase() === "index.html") return 1;
            return a.path.localeCompare(b.path);
          });
          return files;
        }
      }
    } catch {
      // Fall through to the single-file compatibility shape.
    }
  }
  return [{ path: "index.html", content: html }];
}

export function serializeProjectFiles(files: ProjectFile[]): string {
  const ordered = [...files].sort((a, b) => {
    if (a.path.toLowerCase() === "index.html") return -1;
    if (b.path.toLowerCase() === "index.html") return 1;
    return a.path.localeCompare(b.path);
  });
  return ordered
    .map(
      (file) =>
        `<<<MOLECULE_FILE path="${file.path}">>>\n${file.content}\n<<<MOLECULE_END>>>`,
    )
    .join("\n");
}

export function projectFilesBytes(files: ProjectFile[]): number {
  return files.reduce((sum, file) => sum + htmlBytes(file.content), 0);
}
