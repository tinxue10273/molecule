import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { newVisitorId } from "./ids";
import { isAllowedOrigin } from "./origin";

export const VISITOR_COOKIE = "molecule_vid";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export type VisitorSession = {
  id: string;
  isNew: boolean;
  secure: boolean;
};

/** Read the anonymous visitor id in a Server Component (never creates one). */
export async function readVisitorId(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(VISITOR_COOKIE)?.value;
  return value ? value : null;
}

/** Read the visitor id from an API request without creating one. */
export function getVisitorIdFromRequest(request: NextRequest): string | null {
  const existing = request.cookies.get(VISITOR_COOKIE)?.value;
  return existing || null;
}

function requestProtocol(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-proto");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.nextUrl.protocol.replace(":", "") || "http";
}

/** Read or create an anonymous visitor id for an API request. */
export function getVisitorSession(request: NextRequest): VisitorSession {
  const existing = request.cookies.get(VISITOR_COOKIE)?.value;
  return {
    id: existing || newVisitorId(),
    isNew: !existing,
    secure: requestProtocol(request) === "https",
  };
}

export function attachVisitorCookie<T extends NextResponse>(
  response: T,
  session: VisitorSession,
): T {
  if (session.isNew) {
    response.cookies.set({
      name: VISITOR_COOKIE,
      value: session.id,
      httpOnly: true,
      sameSite: "lax",
      secure: session.secure,
      path: "/",
      maxAge: ONE_YEAR_SECONDS,
    });
  }
  return response;
}

/**
 * Mutating browser APIs must be JSON and same-origin. This also stops a
 * sandboxed generated app (opaque origin) from using its parent's cookie.
 */
export function requireJsonSameOrigin(request: NextRequest): NextResponse | null {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式错误" }, { status: 415 });
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return NextResponse.json({ error: "缺少请求来源" }, { status: 403 });
  }
  const allowed = isAllowedOrigin(origin, {
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    protocol: requestProtocol(request),
    fallbackOrigin: request.nextUrl.origin,
  });
  if (!allowed) {
    return NextResponse.json({ error: "不允许的请求来源" }, { status: 403 });
  }
  return null;
}

export async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
