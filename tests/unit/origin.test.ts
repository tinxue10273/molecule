import { describe, expect, it } from "vitest";
import { allowedOrigins, isAllowedOrigin } from "@/lib/origin";

const base = {
  host: "127.0.0.1:3000",
  protocol: "http",
  fallbackOrigin: "http://localhost:3000",
};

describe("allowedOrigins", () => {
  it("uses the Host header before Next's internal fallback origin", () => {
    expect(allowedOrigins(base)).toEqual(["http://127.0.0.1:3000"]);
  });

  it("also accepts x-forwarded-host", () => {
    expect(
      allowedOrigins({
        host: "internal:3000",
        forwardedHost: "app.example.com, proxy.internal",
        protocol: "https",
        fallbackOrigin: "http://localhost:3000",
      }),
    ).toEqual(["https://internal:3000", "https://app.example.com"]);
  });

  it("falls back only when no host headers exist", () => {
    expect(
      allowedOrigins({
        host: null,
        forwardedHost: null,
        protocol: "http",
        fallbackOrigin: "http://localhost:3000",
      }),
    ).toEqual(["http://localhost:3000"]);
  });
});

describe("isAllowedOrigin", () => {
  it("allows requests without an Origin header", () => {
    expect(isAllowedOrigin(null, base)).toBe(true);
  });

  it("regression: allows 127.0.0.1 even when Next resolves nextUrl as localhost", () => {
    expect(isAllowedOrigin("http://127.0.0.1:3000", base)).toBe(true);
    expect(isAllowedOrigin("http://localhost:3000", base)).toBe(false);
  });

  it("rejects a different scheme", () => {
    expect(isAllowedOrigin("https://example.com", {
      host: "example.com",
      protocol: "https",
      fallbackOrigin: "http://localhost:3000",
    })).toBe(true);
    expect(isAllowedOrigin("http://example.com", {
      host: "example.com",
      protocol: "https",
      fallbackOrigin: "http://localhost:3000",
    })).toBe(false);
  });

  it("rejects a different host", () => {
    expect(isAllowedOrigin("https://evil.example", {
      host: "app.example.com",
      protocol: "https",
      fallbackOrigin: "http://localhost:3000",
    })).toBe(false);
  });

  it("rejects malformed and opaque origins", () => {
    expect(isAllowedOrigin("not a url", base)).toBe(false);
    expect(isAllowedOrigin("null", base)).toBe(false);
  });
});
