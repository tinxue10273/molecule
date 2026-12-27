import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { getProjectForVisitor, saveProjectStorage } from "@/lib/projects";
import {
  getVisitorIdFromRequest,
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import { firstIssue, storageSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = requireJsonSameOrigin(request);
  if (guard) return guard;

  try {
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");

    const project = await getProjectForVisitor(id, visitorId);
    if (!project) return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");

    const body = await readJsonBody<unknown>(request);
    const parsed = storageSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const data: Record<string, string> = Object.create(null);
    for (const [key, value] of parsed.data.entries) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      data[key] = value;
    }

    const saved = await saveProjectStorage(id, data);
    if (!saved) {
      return jsonError(413, "应用保存的数据超过了 200KB 上限。", "STORAGE_FULL");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalError("projects:storage", error);
  }
}
