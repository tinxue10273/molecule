import { describe, expect, it } from "vitest";
import { parseQaChecksFromFiles } from "@/lib/qa";

describe("generated interaction checks", () => {
  it("parses and clamps valid qa.json checks", () => {
    const checks = parseQaChecksFromFiles([
      {
        path: "qa.json",
        content: JSON.stringify({
          checks: [
            {
              name: "添加待办",
              steps: [
                { action: "fill", selector: "#input", value: "测试" },
                { action: "click", selector: "button[type=submit]" },
                { action: "expectText", text: "测试", extra: "ignored" },
                { action: "wait", ms: 99999 },
                { action: "navigate", url: "https://example.com" },
              ],
            },
          ],
        }),
      },
    ]);
    expect(checks).toHaveLength(1);
    expect(checks?.[0].steps).toEqual([
      { action: "fill", selector: "#input", value: "测试" },
      { action: "click", selector: "button[type=submit]" },
      { action: "expectText", text: "测试" },
    ]);
  });

  it("returns null for missing, malformed or unsupported QA files", () => {
    expect(parseQaChecksFromFiles([])).toBeNull();
    expect(
      parseQaChecksFromFiles([{ path: "qa.json", content: "not json" }]),
    ).toBeNull();
    expect(
      parseQaChecksFromFiles([
        { path: "qa.json", content: JSON.stringify({ checks: [] }) },
      ]),
    ).toBeNull();
    expect(
      parseQaChecksFromFiles([
        {
          path: "qa.json",
          content: JSON.stringify({
            checks: [{ name: "bad", steps: [{ action: "eval", code: "1+1" }] }],
          }),
        },
      ]),
    ).toBeNull();
  });
});
