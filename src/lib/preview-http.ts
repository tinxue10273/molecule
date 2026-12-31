import { NextResponse } from "next/server";
import { injectPreviewRuntime } from "./preview-runtime";
import { IFRAME_SANDBOX } from "./sandbox";

/**
 * Locked-down policy for generated apps. CSP `sandbox` mirrors the iframe
 * attribute (and protects direct visits), while frame-ancestors keeps the
 * preview embeddable only by Molecule itself.
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src blob:",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'none'",
  `sandbox ${IFRAME_SANDBOX}`,
  "frame-ancestors 'self'",
].join("; ");

export function previewResponse(html: string, options: {
  initialStorage?: Record<string, string>;
  persist: boolean;
}): NextResponse {
  const body = injectPreviewRuntime(html, options);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": PREVIEW_CSP,
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    },
  });
}
