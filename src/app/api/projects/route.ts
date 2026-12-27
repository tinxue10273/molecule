import { NextResponse, type NextRequest } from "next/server";
import { jsonError, internalError } from "@/lib/api";
import { createProject, listProjects } from "@/lib/projects";
import {
  attachVisitorCookie,
  getVisitorSession,
  readJsonBody,
  requireJsonSameOrigin,
} from "@/lib/session";
import { createProjectSchema, firstIssue } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = getVisitorSession(request);
    const projects = await listProjects(session.id);
    const response = NextResponse.json(
      { projects },
      { headers: { "Cache-Control": "no-store" } },
    );
    return attachVisitorCookie(response, session);
  } catch (error) {
    return internalError("projects:list", error);
  }
}

export async function POST(request: NextRequest) {
  const guard = requireJsonSameOrigin(request);
  if (guard) return guard;

  try {
    const body = await readJsonBody<unknown>(request);
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) return jsonError(400, firstIssue(parsed.error));

    const session = getVisitorSession(request);
    const project = await createProject(session.id, parsed.data.prompt);
    const response = NextResponse.json({ project }, { status: 201 });
    return attachVisitorCookie(response, session);
  } catch (error) {
    return internalError("projects:create", error);
  }
}
