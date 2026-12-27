import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { restoreVersion } from "@/lib/projects";
import {
  getVisitorIdFromRequest,
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import { firstIssue, restoreSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = requireJsonSameOrigin(request);
  if (guard) return guard;

  try {
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");

    const body = await readJsonBody<unknown>(request);
    const parsed = restoreSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const detail = await restoreVersion(id, visitorId, parsed.data.versionId);
    if (!detail) return jsonError(404, "项目或版本不存在。");

    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return internalError("versions:restore", error);
  }
}
