import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { getProjectDetail } from "@/lib/projects";
import { getVisitorIdFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) {
      return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");
    }
    const detail = await getProjectDetail(id, visitorId);
    if (!detail) {
      return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");
    }
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return internalError("projects:detail", error);
  }
}
