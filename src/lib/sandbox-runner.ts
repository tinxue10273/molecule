import { runBackendSandbox } from "./backend-sandbox";
import { newId } from "./ids";
import { recordSandboxRun } from "./sandbox-runs";
import type { SandboxRun, SandboxTrigger } from "./types";

/**
 * Execute a generated version in the independent backend sandbox and persist
 * the result. Recording is best-effort so a database/telemetry failure cannot
 * break the user's generation flow; the caller still receives a usable report.
 */
export async function runVersionSandbox(input: {
  projectId: string;
  versionId: string;
  trigger: SandboxTrigger;
  html: string;
}): Promise<SandboxRun> {
  const report = await runBackendSandbox(input.html);
  try {
    const recorded = await recordSandboxRun({
      projectId: input.projectId,
      versionId: input.versionId,
      trigger: input.trigger,
      report,
    });
    if (recorded) return recorded;
  } catch (error) {
    console.error(
      "[sandbox:record]",
      error instanceof Error ? error.message : String(error),
    );
  }
  return {
    ...report,
    id: newId("sbx"),
    projectId: input.projectId,
    versionId: input.versionId,
    trigger: input.trigger,
    createdAt: Date.now(),
  };
}
