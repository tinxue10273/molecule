import { describe, expect, it } from "vitest";
import { formatBytes, formatDateTime, formatShortDate, formatTime } from "@/lib/format";

describe("format helpers", () => {
  it("formats dates deterministically in Asia/Shanghai", () => {
    expect(formatShortDate(0)).toBe("1月1日");
    expect(formatDateTime(0)).toBe("1970年1月1日 08:00");
    expect(formatTime(0)).toBe("08:00");
  });

  it("formats byte sizes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});
