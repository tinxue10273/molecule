import { NextResponse, type NextRequest } from "next/server";
import { internalError, jsonError } from "@/lib/api";
import {
  getCurrentVersion,
  getProjectForVisitor,
  getVersionWithHtml,
} from "@/lib/projects";
import { getVisitorIdFromRequest } from "@/lib/session";
import { createZip } from "@/lib/zip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const visitorId = getVisitorIdFromRequest(request);
    if (!visitorId) return jsonError(404, "无法导出这个项目。");

    const project = await getProjectForVisitor(id, visitorId);
    if (!project) return jsonError(404, "无法导出这个项目。");

    const requestedVersion = request.nextUrl.searchParams.get("v");
    const version = requestedVersion
      ? await getVersionWithHtml(id, requestedVersion)
      : await getCurrentVersion(id);
    if (!version) return jsonError(404, "还没有可导出的版本。");

    if (request.nextUrl.searchParams.get("format") === "zip") {
      const zip = createZip(version.files);
      return new NextResponse(new Uint8Array(zip), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="molecule-v${version.number}.zip"`,
          "Content-Length": String(zip.length),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return new NextResponse(version.html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="molecule-v${version.number}.html"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        // Defence in depth if a browser renders this URL instead of downloading it.
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch (error) {
    return internalError("projects:export", error);
  }
}
