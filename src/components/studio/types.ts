import type { Plan } from "@/lib/types";

export type StepStatus = "idle" | "running" | "done" | "error" | "stopped";

export type StepName = "plan" | "code" | "validate" | "sandbox";

export type LiveGeneration = {
  prompt: string;
  status: "running" | "error" | "stopped";
  steps: Record<StepName, StepStatus>;
  plan?: Plan;
  codeTail: string;
  codeChars: number;
  error?: string;
  isEdit: boolean;
  startedAt: number;
};

export type PreviewView = "preview" | "code";
