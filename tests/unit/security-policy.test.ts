import { describe, expect, it } from "vitest";
import { IFRAME_SANDBOX } from "@/lib/sandbox";
import { PREVIEW_CSP } from "@/lib/preview-http";

describe("generated-app isolation policy", () => {
  it("never grants same-origin access to generated code", () => {
    expect(IFRAME_SANDBOX.split(/\s+/)).not.toContain("allow-same-origin");
    expect(PREVIEW_CSP).not.toContain("allow-same-origin");
  });

  it("does not let generated code open popups, download files or show modals", () => {
    const sandboxTokens = IFRAME_SANDBOX.split(/\s+/);
    expect(sandboxTokens).not.toContain("allow-popups");
    expect(sandboxTokens).not.toContain("allow-popups-to-escape-sandbox");
    expect(sandboxTokens).not.toContain("allow-downloads");
    expect(sandboxTokens).not.toContain("allow-modals");
  });

  it("blocks outbound network and form/frame escape from preview", () => {
    expect(PREVIEW_CSP).toContain("connect-src 'none'");
    expect(PREVIEW_CSP).toContain("form-action 'none'");
    expect(PREVIEW_CSP).toContain("frame-src 'none'");
    expect(PREVIEW_CSP).not.toContain("https:");
    expect(PREVIEW_CSP).not.toContain("http:");
  });

  it("mirrors the iframe sandbox in the CSP sandbox directive", () => {
    expect(PREVIEW_CSP).toContain(`sandbox ${IFRAME_SANDBOX}`);
    expect(PREVIEW_CSP).toContain("frame-ancestors 'self'");
  });
});
