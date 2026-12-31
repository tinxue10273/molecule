import { getDb } from "./db";
import { newId, newShareToken } from "./ids";
import { MAX_STORAGE_BYTES } from "./limits";
import { parseStoredFiles } from "./project-files";
import { getLatestSandboxRun } from "./sandbox-runs";
import type {
  Plan,
  ProjectDetail,
  ProjectFile,
  ProjectRecord,
  ProjectSummary,
  PublicProject,
  VersionSummary,
  VersionWithHtml,
} from "./types";

type Raw = Record<string, unknown>;

function asRaw(row: unknown): Raw {
  return row as Raw;
}

function asNullableString(value: unknown): string | null {
  return value === null || value === undefined || value === "" ? null : String(value);
}

function parseFeatures(value: unknown): string[] {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string").slice(0, 8);
  } catch {
    return [];
  }
}

function mapProject(row: Raw): ProjectRecord {
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    tagline: String(row.tagline ?? ""),
    initialPrompt: String(row.initial_prompt ?? ""),
    currentVersionId: asNullableString(row.current_version_id),
    shareToken: asNullableString(row.share_token),
    publishedVersionId: asNullableString(row.published_version_id),
    publishedAt:
      row.published_at === null || row.published_at === undefined
        ? null
        : Number(row.published_at),
    sharedWrites: Boolean(Number(row.shared_writes ?? 0)),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapVersion(row: Raw): VersionSummary {
  return {
    id: String(row.id),
    number: Number(row.number),
    title: String(row.title ?? ""),
    tagline: String(row.tagline ?? ""),
    summary: String(row.summary ?? ""),
    features: parseFeatures(row.features),
    prompt: String(row.prompt ?? ""),
    createdAt: Number(row.created_at),
  };
}

function withHtml(version: VersionSummary, row: Raw): VersionWithHtml {
  const html = String(row.html ?? "");
  return { ...version, html, files: parseStoredFiles(row.files, html) };
}

export function deriveProjectTitle(prompt: string): string {
  const compact = prompt.replace(/\s+/g, " ").trim();
  const chars = Array.from(compact);
  if (chars.length === 0) return "未命名项目";
  return chars.length > 24 ? `${chars.slice(0, 24).join("")}…` : compact;
}

export async function createProject(
  visitorId: string,
  prompt: string,
): Promise<ProjectRecord> {
  const db = await getDb();
  const id = newId("prj");
  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO projects (id, visitor_id, title, initial_prompt, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, visitorId, deriveProjectTitle(prompt), prompt, now, now],
  });
  return {
    id,
    title: deriveProjectTitle(prompt),
    tagline: "",
    initialPrompt: prompt,
    currentVersionId: null,
    shareToken: null,
    publishedVersionId: null,
    publishedAt: null,
    sharedWrites: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listProjects(visitorId: string): Promise<ProjectSummary[]> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT p.*,
                 (SELECT COUNT(*) FROM versions v WHERE v.project_id = p.id) AS version_count
          FROM projects p
          WHERE p.visitor_id = ?
          ORDER BY p.updated_at DESC
          LIMIT 60`,
    args: [visitorId],
  });
  return result.rows.map((row) => {
    const raw = asRaw(row);
    return { ...mapProject(raw), versionCount: Number(raw.version_count ?? 0) };
  });
}

export async function getProjectForVisitor(
  id: string,
  visitorId: string,
): Promise<ProjectRecord | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT * FROM projects WHERE id = ? AND visitor_id = ?",
    args: [id, visitorId],
  });
  const row = result.rows[0];
  return row ? mapProject(asRaw(row)) : null;
}

export async function getProjectById(id: string): Promise<ProjectRecord | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT * FROM projects WHERE id = ?",
    args: [id],
  });
  const row = result.rows[0];
  return row ? mapProject(asRaw(row)) : null;
}

export async function listVersionSummaries(projectId: string): Promise<VersionSummary[]> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT id, number, title, tagline, summary, features, prompt, created_at
          FROM versions
          WHERE project_id = ?
          ORDER BY number ASC`,
    args: [projectId],
  });
  return result.rows.map((row) => mapVersion(asRaw(row)));
}

export async function getVersionWithHtml(
  projectId: string,
  versionId: string,
): Promise<VersionWithHtml | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT id, number, title, tagline, summary, features, prompt, html, files, created_at
          FROM versions
          WHERE project_id = ? AND id = ?`,
    args: [projectId, versionId],
  });
  const row = result.rows[0];
  if (!row) return null;
  const raw = asRaw(row);
  return withHtml(mapVersion(raw), raw);
}

export async function getCurrentVersion(projectId: string): Promise<VersionWithHtml | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT v.id, v.number, v.title, v.tagline, v.summary, v.features, v.prompt,
                 v.html, v.files, v.created_at
          FROM projects p
          JOIN versions v ON v.id = p.current_version_id AND v.project_id = p.id
          WHERE p.id = ?`,
    args: [projectId],
  });
  const row = result.rows[0];
  if (!row) return null;
  const raw = asRaw(row);
  return withHtml(mapVersion(raw), raw);
}

export async function getProjectDetail(
  id: string,
  visitorId: string,
): Promise<ProjectDetail | null> {
  const project = await getProjectForVisitor(id, visitorId);
  if (!project) return null;
  const versions = await listVersionSummaries(id);
  const latestSandbox = project.currentVersionId
    ? await getLatestSandboxRun(id, project.currentVersionId)
    : null;
  return {
    project,
    versions,
    currentVersionId: project.currentVersionId,
    latestSandbox,
  };
}

export async function updateProjectMeta(
  id: string,
  visitorId: string,
  plan: Pick<Plan, "title" | "tagline">,
): Promise<ProjectRecord | null> {
  const db = await getDb();
  const now = Date.now();
  await db.execute({
    sql: `UPDATE projects
          SET title = ?, tagline = ?, updated_at = ?
          WHERE id = ? AND visitor_id = ?`,
    args: [
      plan.title.trim() || "未命名项目",
      plan.tagline.trim(),
      now,
      id,
      visitorId,
    ],
  });
  return getProjectForVisitor(id, visitorId);
}

export type NewVersionInput = {
  prompt: string;
  plan: Plan;
  html: string;
  files?: ProjectFile[];
  model: string | null;
};

export async function addVersion(
  projectId: string,
  input: NewVersionInput,
): Promise<{ version: VersionSummary; project: ProjectRecord }> {
  const db = await getDb();
  const project = await getProjectById(projectId);
  if (!project) throw new Error("Project not found");

  const maxResult = await db.execute({
    sql: "SELECT COALESCE(MAX(number), 0) AS max_number FROM versions WHERE project_id = ?",
    args: [projectId],
  });
  const number = Number(maxResult.rows[0]?.max_number ?? 0) + 1;
  const versionId = newId("ver");
  const now = Date.now();
  const title = input.plan.title.trim() || project.title;
  const tagline = input.plan.tagline.trim();
  const files =
    input.files && input.files.length > 0
      ? input.files
      : [{ path: "index.html", content: input.html }];

  await db.batch(
    [
      {
        sql: `INSERT INTO versions
                (id, project_id, number, prompt, title, tagline, summary, features, html, files, model, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          versionId,
          projectId,
          number,
          input.prompt,
          title,
          tagline,
          input.plan.summary,
          JSON.stringify(input.plan.features),
          input.html,
          JSON.stringify(files),
          input.model,
          now,
        ],
      },
      {
        sql: `UPDATE projects
              SET current_version_id = ?, title = ?, tagline = ?, updated_at = ?
              WHERE id = ?`,
        args: [versionId, title, tagline || project.tagline, now, projectId],
      },
    ],
    "write",
  );

  const version: VersionSummary = {
    id: versionId,
    number,
    title,
    tagline: tagline || project.tagline,
    summary: input.plan.summary,
    features: input.plan.features,
    prompt: input.prompt,
    createdAt: now,
  };
  const updatedProject = (await getProjectById(projectId)) ?? {
    ...project,
    currentVersionId: versionId,
    title,
    tagline: tagline || project.tagline,
    updatedAt: now,
  };
  return { version, project: updatedProject };
}

export async function restoreVersion(
  id: string,
  visitorId: string,
  versionId: string,
): Promise<ProjectDetail | null> {
  const project = await getProjectForVisitor(id, visitorId);
  if (!project) return null;
  const version = await getVersionWithHtml(id, versionId);
  if (!version) return null;
  const db = await getDb();
  await db.execute({
    sql: `UPDATE projects
          SET current_version_id = ?, title = ?, tagline = ?, updated_at = ?
          WHERE id = ? AND visitor_id = ?`,
    args: [
      versionId,
      version.title || project.title,
      version.tagline || project.tagline,
      Date.now(),
      id,
      visitorId,
    ],
  });
  return getProjectDetail(id, visitorId);
}

export type PublishResult = {
  token: string;
  publishedVersionId: string;
};

export async function publishProject(
  id: string,
  visitorId: string,
): Promise<PublishResult | null> {
  const project = await getProjectForVisitor(id, visitorId);
  if (!project || !project.currentVersionId) return null;

  const db = await getDb();
  const now = Date.now();
  const versionId = project.currentVersionId;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = project.shareToken ?? newShareToken();
    try {
      await db.execute({
        sql: `UPDATE projects
              SET share_token = ?, published_version_id = ?, published_at = ?
              WHERE id = ? AND visitor_id = ?`,
        args: [token, versionId, now, id, visitorId],
      });
      return { token, publishedVersionId: versionId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const isTokenCollision =
        !project.shareToken && /unique|constraint/i.test(message);
      if (!isTokenCollision) throw error;
    }
  }
  return null;
}

export async function setSharedWrites(
  id: string,
  visitorId: string,
  enabled: boolean,
): Promise<ProjectRecord | null> {
  const project = await getProjectForVisitor(id, visitorId);
  if (!project) return null;
  const db = await getDb();
  await db.execute({
    sql: `UPDATE projects
          SET shared_writes = ?, updated_at = ?
          WHERE id = ? AND visitor_id = ?`,
    args: [enabled ? 1 : 0, Date.now(), id, visitorId],
  });
  return getProjectForVisitor(id, visitorId);
}

export async function unpublishProject(
  id: string,
  visitorId: string,
): Promise<boolean> {
  const db = await getDb();
  const result = await db.execute({
    sql: `UPDATE projects
          SET published_version_id = NULL, published_at = NULL
          WHERE id = ? AND visitor_id = ?`,
    args: [id, visitorId],
  });
  return result.rowsAffected > 0;
}

export async function getPublicProjectByToken(
  token: string,
): Promise<PublicProject | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT p.id AS project_id, p.title AS project_title, p.tagline AS project_tagline,
                 p.share_token, p.shared_writes,
                 v.id, v.number, v.title, v.tagline, v.summary, v.features, v.prompt,
                 v.html, v.files, v.created_at
          FROM projects p
          JOIN versions v ON v.id = p.published_version_id AND v.project_id = p.id
          WHERE p.share_token = ?`,
    args: [token],
  });
  const row = result.rows[0];
  if (!row) return null;
  const raw = asRaw(row);
  return {
    projectId: String(raw.project_id),
    title: String(raw.project_title ?? raw.title ?? ""),
    tagline: String(raw.project_tagline ?? raw.tagline ?? ""),
    shareToken: String(raw.share_token),
    sharedWrites: Boolean(Number(raw.shared_writes ?? 0)),
    version: withHtml(mapVersion(raw), raw),
  };
}

export async function getProjectStorage(
  projectId: string,
): Promise<Record<string, string>> {
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT data FROM project_storage WHERE project_id = ?",
    args: [projectId],
  });
  const row = result.rows[0];
  if (!row) return {};
  try {
    const parsed: unknown = JSON.parse(String(row.data ?? "{}"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export async function saveProjectStorage(
  projectId: string,
  data: Record<string, string>,
): Promise<boolean> {
  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized, "utf8") > MAX_STORAGE_BYTES) return false;

  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO project_storage (project_id, data, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT (project_id) DO UPDATE
          SET data = excluded.data, updated_at = excluded.updated_at`,
    args: [projectId, serialized, Date.now()],
  });
  return true;
}

export async function deleteProject(id: string, visitorId: string): Promise<boolean> {
  const project = await getProjectForVisitor(id, visitorId);
  if (!project) return false;
  const db = await getDb();
  await db.batch(
    [
      { sql: "DELETE FROM project_storage WHERE project_id = ?", args: [id] },
      { sql: "DELETE FROM versions WHERE project_id = ?", args: [id] },
      { sql: "DELETE FROM projects WHERE id = ? AND visitor_id = ?", args: [id, visitorId] },
    ],
    "write",
  );
  return true;
}
