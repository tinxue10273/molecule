function firstHeaderValue(value: string | null | undefined): string | null {
  const first = value?.split(",")[0]?.trim();
  return first || null;
}

export type OriginCheckInput = {
  host: string | null;
  forwardedHost?: string | null;
  protocol: string;
  fallbackOrigin: string;
};

/**
 * Expected origins for a request. Host headers are the source of truth;
 * request.nextUrl.origin can resolve to "localhost" behind Next's server even
 * when the request arrived via 127.0.0.1 or a reverse proxy.
 */
export function allowedOrigins(input: OriginCheckInput): string[] {
  const origins = new Set<string>();
  const host = firstHeaderValue(input.host);
  if (host) origins.add(`${input.protocol}://${host}`);
  const forwardedHost = firstHeaderValue(input.forwardedHost);
  if (forwardedHost) origins.add(`${input.protocol}://${forwardedHost}`);
  if (origins.size === 0) origins.add(input.fallbackOrigin);
  return Array.from(origins);
}

export function isAllowedOrigin(
  origin: string | null,
  input: OriginCheckInput,
): boolean {
  if (!origin) return true;
  try {
    const actual = new URL(origin).origin;
    return allowedOrigins(input).includes(actual);
  } catch {
    return false;
  }
}
