import { NextResponse } from "next/server";

export function jsonError(status: number, message: string, code?: string): NextResponse {
  return NextResponse.json(
    code ? { error: message, code } : { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function internalError(scope: string, error: unknown): NextResponse {
  console.error(`[${scope}]`, error);
  return jsonError(500, "服务暂时不可用，请稍后重试。", "INTERNAL_ERROR");
}
