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
  createdAt: number;
  updatedAt: number;
};

export type ProjectSummary = ProjectRecord & {
  versionCount: number;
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
};

export type ProjectDetail = {
  project: ProjectRecord;
  versions: VersionSummary[];
  currentVersionId: string | null;
};

export type PublicProject = {
  projectId: string;
  title: string;
  tagline: string;
  shareToken: string;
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
};
