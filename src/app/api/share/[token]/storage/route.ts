import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import {
  getPublicProjectByToken,
  saveProjectStorage,
} from "@/lib/projects";
import {
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import { firstIssue, storageSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/**
 * Shared generated-app backend. Only enabled projects accept writes from
 * share-link visitors; the owner opts in from the publish dialog. The data is
 * the same project_storage record the owner preview already uses, so a viewer
 * and the author see one shared state.
 */
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const guard = requireJsonSameOrigin(request);
  if (guard) return guard;

  try {
    const { token } = await context.params;
    const published = await getPublicProjectByToken(token);
    if (!published) {
      return jsonError(404, "这个分享链接不存在，或者项目已取消发布。");
    }
    if (!published.sharedWrites) {
      return jsonError(403, "这个分享页是只读的，不能写入共享数据。");
    }

    const body = await readJsonBody<unknown>(request);
    const parsed = storageSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const data: Record<string, string> = Object.create(null);
    for (const [key, value] of parsed.data.entries) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      data[key] = value;
    }

    const saved = await saveProjectStorage(published.projectId, data);
    if (!saved) {
      return jsonError(413, "应用保存的数据超过了 200KB 上限。", "STORAGE_FULL");
    }
    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return internalError("share:storage", error);
  }
}
