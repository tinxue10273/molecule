import type { NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { previewResponse } from "@/lib/preview-http";
import {
  getProjectStorage,
  getPublicProjectByToken,
} from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const published = await getPublicProjectByToken(token);
    if (!published) return jsonError(404, "这个分享链接不存在，或者项目已取消发布。");

    const initialStorage = await getProjectStorage(published.projectId);
    return previewResponse(published.version.html, {
      initialStorage,
      persist: published.sharedWrites,
    });
  } catch (error) {
    return internalError("preview:share", error);
  }
}
