import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { warmBackendSandbox } from "@/lib/backend-sandbox";
import { getVersionWithHtml, restoreVersion } from "@/lib/projects";
import { runVersionSandbox } from "@/lib/sandbox-runner";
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
    warmBackendSandbox();
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");

    const body = await readJsonBody<unknown>(request);
    const parsed = restoreSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const detail = await restoreVersion(id, visitorId, parsed.data.versionId);
    if (!detail) return jsonError(404, "项目或版本不存在。");

    // A rollback must not bypass the server-side execution boundary. Re-run
    // the restored snapshot in the independent sandbox and persist the result.
    const version = await getVersionWithHtml(id, parsed.data.versionId);
    if (!version) return jsonError(404, "项目或版本不存在。");
    const sandbox = await runVersionSandbox({
      projectId: id,
      versionId: parsed.data.versionId,
      trigger: "restore",
      html: version.html,
      files: version.files,
    });

    return NextResponse.json(
      { ...detail, latestSandbox: sandbox },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return internalError("versions:restore", error);
  }
}
