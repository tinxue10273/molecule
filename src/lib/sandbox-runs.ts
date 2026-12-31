import { getDb } from "./db";
import { newId } from "./ids";
import type {
  SandboxInteraction,
  SandboxReport,
  SandboxRun,
  SandboxRunStatus,
  SandboxTrigger,
} from "./types";

/**
 * Persistent backend-sandbox evidence. Sandbox output is untrusted data too,
 * so reads are defensive and only expected fields are accepted from storage.
 */

const STATUSES: SandboxRunStatus[] = [
  "ok",
  "qa_failed",
  "runtime_error",
  "timeout",
  "unavailable",
  "skipped",
];
const TRIGGERS: SandboxTrigger[] = ["generate", "restore", "publish"];

function text(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/\0/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => text(item, 300)).filter(Boolean).slice(0, 8);
}

function interactions(value: unknown): SandboxInteraction[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 6).flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const data = item as Record<string, unknown>;
    const status =
      data.status === "passed" || data.status === "failed" || data.status === "skipped"
        ? data.status
        : "failed";
    const steps = Array.isArray(data.steps)
      ? data.steps.slice(0, 10).flatMap((rawStep) => {
          if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) {
            return [];
          }
          const step = rawStep as Record<string, unknown>;
          return [
            {
              action: text(step.action, 40),
              ok: step.ok === true,
              detail: text(step.detail, 300),
              durationMs: Number.isFinite(Number(step.durationMs))
                ? Math.max(0, Math.trunc(Number(step.durationMs)))
                : 0,
            },
          ];
        })
      : [];
    return [
      {
        name: text(data.name, 80) || "交互检查",
        status,
        durationMs: Number.isFinite(Number(data.durationMs))
          ? Math.max(0, Math.trunc(Number(data.durationMs)))
          : 0,
        steps,
      },
    ];
  });
}

function parseReport(value: unknown): SandboxReport | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const status = STATUSES.includes(data.status as SandboxRunStatus)
    ? (data.status as SandboxRunStatus)
    : null;
  if (!status) return null;
  const screenshot =
    typeof data.screenshotDataUrl === "string" &&
    data.screenshotDataUrl.startsWith("data:image/jpeg;base64,") &&
    data.screenshotDataUrl.length <= 700_000
      ? data.screenshotDataUrl
      : null;
  return {
    status,
    ok: status === "ok" && data.ok === true,
    errors: strings(data.errors),
    consoleErrors: strings(data.consoleErrors),
    blockedRequests: Number.isFinite(Number(data.blockedRequests))
      ? Math.max(0, Math.trunc(Number(data.blockedRequests)))
      : 0,
    durationMs: Number.isFinite(Number(data.durationMs))
      ? Math.max(0, Math.trunc(Number(data.durationMs)))
      : 0,
    title: text(data.title, 200),
    previewText: text(data.previewText, 3000),
    interactiveElements: Number.isFinite(Number(data.interactiveElements))
      ? Math.max(0, Math.trunc(Number(data.interactiveElements)))
      : 0,
    interactions: interactions(data.interactions),
    screenshotDataUrl: screenshot,
  };
}

export async function recordSandboxRun(input: {
  projectId: string;
  versionId: string;
  trigger: SandboxTrigger;
  report: SandboxReport;
}): Promise<SandboxRun | null> {
  const db = await getDb();
  const id = newId("sbx");
  const createdAt = Date.now();
  const report: SandboxReport = {
    status: input.report.status,
    ok: input.report.status === "ok" && input.report.ok,
    errors: strings(input.report.errors),
    consoleErrors: strings(input.report.consoleErrors),
    blockedRequests: Math.max(0, Math.trunc(input.report.blockedRequests || 0)),
    durationMs: Math.max(0, Math.trunc(input.report.durationMs || 0)),
    title: text(input.report.title, 200),
    previewText: text(input.report.previewText, 3000),
    interactiveElements: Math.max(
      0,
      Math.trunc(input.report.interactiveElements || 0),
    ),
    interactions: interactions(input.report.interactions),
    screenshotDataUrl:
      typeof input.report.screenshotDataUrl === "string" &&
      input.report.screenshotDataUrl.startsWith("data:image/jpeg;base64,") &&
      input.report.screenshotDataUrl.length <= 700_000
        ? input.report.screenshotDataUrl
        : null,
  };
  await db.execute({
    sql: `INSERT INTO sandbox_runs
            (id, project_id, version_id, trigger, status, ok, report, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      input.projectId,
      input.versionId,
      input.trigger,
      report.status,
      report.ok ? 1 : 0,
      JSON.stringify(report),
      createdAt,
    ],
  });
  return {
    ...report,
    id,
    projectId: input.projectId,
    versionId: input.versionId,
    trigger: input.trigger,
    createdAt,
  };
}

export async function getLatestSandboxRun(
  projectId: string,
  versionId: string,
): Promise<SandboxRun | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT id, project_id, version_id, trigger, report, created_at
          FROM sandbox_runs
          WHERE project_id = ? AND version_id = ?
          ORDER BY created_at DESC
          LIMIT 1`,
    args: [projectId, versionId],
  });
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(row.report ?? "null"));
  } catch {
    return null;
  }
  const report = parseReport(parsed);
  if (!report) return null;
  const trigger = TRIGGERS.includes(row.trigger as SandboxTrigger)
    ? (row.trigger as SandboxTrigger)
    : "generate";
  return {
    ...report,
    id: String(row.id),
    projectId: String(row.project_id),
    versionId: String(row.version_id),
    trigger,
    createdAt: Number(row.created_at),
  };
}
