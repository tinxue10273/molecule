import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import { warmBackendSandbox } from "@/lib/backend-sandbox";
import {
  getProjectForVisitor,
  getVersionWithHtml,
  publishProject,
  setSharedWrites,
  unpublishProject,
} from "@/lib/projects";
import { runVersionSandbox } from "@/lib/sandbox-runner";
import {
  getVisitorIdFromRequest,
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import { firstIssue, shareSchema } from "@/lib/validation";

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
    const parsed = shareSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const project = await getProjectForVisitor(id, visitorId);
    if (!project) return jsonError(404, "项目不存在，或者这个浏览器没有访问权限。");

    if (parsed.data.action === "unpublish") {
      await unpublishProject(id, visitorId);
      const updated = await getProjectForVisitor(id, visitorId);
      return NextResponse.json(
        { project: updated },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (parsed.data.action === "settings") {
      if (typeof parsed.data.sharedWrites !== "boolean") {
        return jsonError(400, "缺少共享数据开关的值。");
      }
      const updated = await setSharedWrites(
        id,
        visitorId,
        parsed.data.sharedWrites,
      );
      if (!updated) return jsonError(404, "项目不存在。");
      return NextResponse.json(
        { project: updated },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!project.currentVersionId) {
      return jsonError(409, "先生成一个应用并预览，再发布。");
    }

    const published = await publishProject(id, visitorId);
    if (!published) return jsonError(409, "当前版本无法发布，请稍后再试。");

    // Every public snapshot is also executed in the isolated backend sandbox;
    // publication never depends on client-side preview behavior.
    const version = await getVersionWithHtml(id, published.publishedVersionId);
    const sandbox = version
      ? await runVersionSandbox({
          projectId: id,
          versionId: published.publishedVersionId,
          trigger: "publish",
          html: version.html,
          files: version.files,
        })
      : null;

    const updated = await getProjectForVisitor(id, visitorId);
    return NextResponse.json(
      {
        project: updated,
        shareToken: published.token,
        publishedVersionId: published.publishedVersionId,
        sandbox,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return internalError("projects:share", error);
  }
}
