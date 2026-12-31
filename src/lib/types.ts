export type Plan = {
  title: string;
  tagline: string;
  summary: string;
  features: string[];
};

export type ProjectRecord = {
  id: string;
  title: string;
  tagline: string;
  initialPrompt: string;
  currentVersionId: string | null;
  shareToken: string | null;
  publishedVersionId: string | null;
  publishedAt: number | null;
  sharedWrites: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ProjectSummary = ProjectRecord & {
  versionCount: number;
};

export type ProjectFile = {
  path: string;
  content: string;
};

export type VersionSummary = {
  id: string;
  number: number;
  title: string;
  tagline: string;
  summary: string;
  features: string[];
  prompt: string;
  createdAt: number;
};

export type VersionWithHtml = VersionSummary & {
  html: string;
  files: ProjectFile[];
};

export type SandboxRunStatus =
  | "ok"
  | "qa_failed"
  | "runtime_error"
  | "timeout"
  | "unavailable"
  | "skipped";

export type SandboxTrigger = "generate" | "restore" | "publish";

export type SandboxInteractionStatus = "passed" | "failed" | "skipped";

export type SandboxInteractionStep = {
  action: string;
  ok: boolean;
  detail: string;
  durationMs: number;
};

export type SandboxInteraction = {
  name: string;
  status: SandboxInteractionStatus;
  durationMs: number;
  steps: SandboxInteractionStep[];
};

export type SandboxReport = {
  status: SandboxRunStatus;
  ok: boolean;
  errors: string[];
  consoleErrors: string[];
  blockedRequests: number;
  durationMs: number;
  title: string;
  previewText: string;
  interactiveElements: number;
  interactions: SandboxInteraction[];
  screenshotDataUrl: string | null;
};

export type SandboxRun = SandboxReport & {
  id: string;
  projectId: string;
  versionId: string;
  trigger: SandboxTrigger;
  createdAt: number;
};

export type ProjectDetail = {
  project: ProjectRecord;
  versions: VersionSummary[];
  currentVersionId: string | null;
  latestSandbox?: SandboxRun | null;
};

export type PublicProject = {
  projectId: string;
  title: string;
  tagline: string;
  shareToken: string;
  sharedWrites: boolean;
  version: VersionWithHtml;
};

export type ApiError = {
  error: string;
  code?: string;
};

export type GenerateDoneEvent = {
  version: VersionSummary;
  projectTitle: string;
  projectTagline: string;
  sandbox?: SandboxRun | null;
};
