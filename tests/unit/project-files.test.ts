import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  assembleProjectHtml,
  parseStoredFiles,
  serializeProjectFiles,
  splitHtmlIntoFiles,
  validateGeneratedProject,
} from "@/lib/project-files";
import { createZip } from "@/lib/zip";

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<title>多文件测试</title>
<style>
  body { color: #111; }
</style>
</head>
<body>
  <main><h1>多文件测试</h1><button id="add">添加</button><div id="out"></div></main>
  <script>
    document.getElementById("add").addEventListener("click", function () {
      document.getElementById("out").textContent = "已添加";
    });
  </script>
</body>
</html>`;

const index = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<title>显式文件包</title>
<link rel="stylesheet" href="./styles.css">
</head>
<body>
  <main><h1>显式文件包</h1><button id="add">添加</button><div id="out"></div></main>
  <script src="./app.js"></script>
</body>
</html>`;

function marker(files: Array<{ path: string; content: string }>): string {
  return files
    .map(
      (file) =>
        `<<<MOLECULE_FILE path="${file.path}">>>\n${file.content}\n<<<MOLECULE_END>>>`,
    )
    .join("\n\n");
}

describe("multi-file projects", () => {
  it("splits legacy single HTML into index/CSS/JS and re-assembles for preview", () => {
    const result = validateGeneratedProject(html);
    expect(result.ok).toBe(true);
    expect(result.files.map((file) => file.path)).toEqual([
      "index.html",
      "styles.css",
      "app.js",
    ]);
    expect(result.files[0].content).toContain('href="./styles.css"');
    expect(result.files[0].content).toContain('src="./app.js"');
    expect(result.files[1].content).toContain("color: #111");
    expect(result.html).toContain('data-molecule-file="styles.css"');
    expect(result.html).toContain('data-molecule-file="app.js"');
    expect(result.html).toContain("已添加");
  });

  it("parses an explicit file bundle and validates the assembled document", () => {
    const raw = `Preamble the parser ignores.\n${marker([
      { path: "index.html", content: index },
      { path: "styles.css", content: "body { color: #222; }" },
      { path: "app.js", content: 'document.title = "多文件";' },
    ])}\nTrailing text is ignored.`;
    const result = validateGeneratedProject(raw);
    expect(result.ok).toBe(true);
    expect(result.files).toHaveLength(3);
    expect(result.html).toContain('data-molecule-file="styles.css"');
    expect(result.html).toContain('data-molecule-file="app.js"');
    expect(result.html).not.toContain("Preamble");
    expect(result.html).toContain("document.title");
  });

  it("accepts markdown fences around individual files and missing END markers", () => {
    const raw = `<<<MOLECULE_FILE path="index.html">>>\n\`\`\`html\n${index}\n\`\`\`\n<<<MOLECULE_FILE path="styles.css">>>\nbody { color: red; }\n<<<MOLECULE_FILE path="app.js">>>\n\`\`\`js\ndocument.title = "x";\n\`\`\``;
    const result = validateGeneratedProject(raw);
    expect(result.ok).toBe(true);
    expect(result.files).toHaveLength(3);
    expect(result.files[0].content.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(result.files[2].content).toBe('document.title = "x";');
  });

  it("rejects missing index, duplicate paths, traversal and empty files", () => {
    expect(
      validateGeneratedProject(
        marker([{ path: "app.js", content: "void 0;" }]),
      ).ok,
    ).toBe(false);
    expect(
      validateGeneratedProject(
        marker([
          { path: "index.html", content: index },
          { path: "index.html", content: index },
        ]),
      ).ok,
    ).toBe(false);
    expect(
      validateGeneratedProject(
        marker([
          { path: "index.html", content: index },
          { path: "../secret.js", content: "x" },
        ]),
      ).ok,
    ).toBe(false);
    expect(
      validateGeneratedProject(
        marker([
          { path: "index.html", content: index },
          { path: "app.js", content: "   " },
        ]),
      ).ok,
    ).toBe(false);
  });

  it("leaves external links in index instead of treating them as local files", () => {
    const external = index.replace(
      '<link rel="stylesheet" href="./styles.css">',
      '<link rel="stylesheet" href="https://cdn.example/x.css">',
    );
    const bundled = assembleProjectHtml([
      { path: "index.html", content: external },
      { path: "styles.css", content: "body { color: red; }" },
    ]);
    expect(bundled).toContain("https://cdn.example/x.css");
    expect(bundled).toContain('data-molecule-file="styles.css"');
  });

  it("serializes files losslessly and falls back for legacy stored rows", () => {
    const files = [
      { path: "index.html", content: index },
      { path: "styles.css", content: "body{}" },
    ];
    const output = serializeProjectFiles(files);
    expect(output).toContain('path="index.html"');
    expect(validateGeneratedProject(output).files).toEqual(files);
    expect(parseStoredFiles(null, html)).toEqual([
      { path: "index.html", content: html },
    ]);
    expect(
      parseStoredFiles(JSON.stringify([{ path: "index.html", content: index }]), ""),
    ).toHaveLength(1);
  });

  it("produces a readable ZIP with deflated file contents", () => {
    const content = "body { color: #123; }\n".repeat(30);
    const zip = createZip(
      [
        { path: "index.html", content: index },
        { path: "styles.css", content },
      ],
      new Date("2027-01-01T00:00:00Z"),
    );
    expect(zip.subarray(0, 4).toString("hex")).toBe("504b0304");
    expect(zip.subarray(zip.length - 22, zip.length - 18).toString("hex")).toBe(
      "504b0506",
    );
    // Walk the second local file entry and inflate it.
    const firstMethod = zip.readUInt16LE(8);
    const firstNameLength = zip.readUInt16LE(26);
    const firstExtraLength = zip.readUInt16LE(28);
    const firstCompressedSize = zip.readUInt32LE(18);
    const secondOffset =
      30 + firstNameLength + firstExtraLength + firstCompressedSize;
    expect(zip.readUInt32LE(secondOffset)).toBe(0x04034b50);
    const secondMethod = zip.readUInt16LE(secondOffset + 8);
    const nameLength = zip.readUInt16LE(secondOffset + 26);
    const extraLength = zip.readUInt16LE(secondOffset + 28);
    const compressedSize = zip.readUInt32LE(secondOffset + 18);
    const dataStart = secondOffset + 30 + nameLength + extraLength;
    const stored = zip.subarray(dataStart, dataStart + compressedSize);
    const unpacked =
      secondMethod === 8 ? inflateRawSync(stored) : stored;
    expect(unpacked.toString("utf8")).toBe(content);
    expect(firstMethod).toBe(8);
  });
});

describe("splitHtmlIntoFiles", () => {
  it("leaves additional inline blocks in index when only the first is extracted", () => {
    const multiple = html.replace(
      "</body>",
      "<script>window.extra = 1;</script></body>",
    );
    const files = splitHtmlIntoFiles(multiple);
    expect(files.map((file) => file.path)).toEqual([
      "index.html",
      "styles.css",
      "app.js",
    ]);
    expect(files[0].content).toContain("window.extra = 1;");
  });
});
