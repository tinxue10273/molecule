import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { getProjectForVisitor, getVersionWithHtml } from "@/lib/projects";
import { getVisitorIdFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; versionId: string }> },
) {
  try {
    const { id, versionId } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, "版本不存在。");

    const project = await getProjectForVisitor(id, visitorId);
    if (!project) return jsonError(404, "版本不存在。");

    const version = await getVersionWithHtml(id, versionId);
    if (!version) return jsonError(404, "版本不存在。");

    return NextResponse.json(
      { version },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return internalError("versions:get", error);
  }
}
