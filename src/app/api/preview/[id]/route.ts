import type { NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { previewResponse } from "@/lib/preview-http";
import {
  getCurrentVersion,
  getProjectForVisitor,
  getProjectStorage,
  getVersionWithHtml,
} from "@/lib/projects";
import { getVisitorIdFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = "预览不可用，可能项目不存在或没有访问权限。";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, NOT_FOUND);

    const project = await getProjectForVisitor(id, visitorId);
    if (!project) return jsonError(404, NOT_FOUND);

    const requestedVersion = request.nextUrl.searchParams.get("v");
    const version = requestedVersion
      ? await getVersionWithHtml(id, requestedVersion)
      : await getCurrentVersion(id);
    if (!version) return jsonError(404, "还没有可预览的版本。");

    const initialStorage = await getProjectStorage(id);
    const persist = request.nextUrl.searchParams.get("thumb") !== "1";

    return previewResponse(version.html, { initialStorage, persist });
  } catch (error) {
    return internalError("preview:owner", error);
  }
}
