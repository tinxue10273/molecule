import type { ProjectFile } from "./types";

export type QaStep =
  | { action: "fill"; selector: string; value: string }
  | { action: "click"; selector: string }
  | { action: "wait"; ms: number }
  | { action: "expectText"; text: string }
  | { action: "expectVisible"; selector: string };

export type QaCheck = {
  name: string;
  steps: QaStep[];
};

const MAX_CHECKS = 3;
const MAX_STEPS = 8;
const ACTIONS = new Set(["fill", "click", "wait", "expectText", "expectVisible"]);

function text(value: unknown, max: number): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

function normalizeStep(raw: unknown): QaStep | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const step = raw as Record<string, unknown>;
  const action = typeof step.action === "string" ? step.action : "";
  if (!ACTIONS.has(action)) return null;
  if (action === "wait") {
    const ms = Number(step.ms);
    if (!Number.isFinite(ms) || ms < 0 || ms > 2000) return null;
    return { action, ms: Math.round(ms) };
  }
  if (action === "expectText") {
    const value = text(step.text, 300);
    return value ? { action, text: value } : null;
  }
  const selector = typeof step.selector === "string" ? step.selector.trim().slice(0, 200) : "";
  if (!selector) return null;
  if (action === "fill") {
    const value = typeof step.value === "string" ? step.value.slice(0, 200) : "";
    return value ? { action, selector, value } : null;
  }
  return action === "click" || action === "expectVisible"
    ? { action, selector }
    : null;
}

/**
 * The model may include qa.json in its file bundle. It is optional and
 * untrusted: malformed checks are dropped, and the sandbox falls back to its
 * safe auto-probe instead of executing arbitrary browser actions.
 */
export function parseQaChecksFromFiles(files: ProjectFile[]): QaCheck[] | null {
  const file = files.find((item) => {
    const path = item.path.toLowerCase();
    return path === "qa.json" || path === "molecule.qa.json";
  });
  if (!file) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const rawChecks = (parsed as Record<string, unknown>).checks;
  if (!Array.isArray(rawChecks) || rawChecks.length === 0) return null;
  const checks: QaCheck[] = [];
  for (const rawCheck of rawChecks.slice(0, MAX_CHECKS)) {
    if (!rawCheck || typeof rawCheck !== "object" || Array.isArray(rawCheck)) {
      continue;
    }
    const name = text((rawCheck as Record<string, unknown>).name, 80) || `检查 ${checks.length + 1}`;
    const rawSteps = (rawCheck as Record<string, unknown>).steps;
    if (!Array.isArray(rawSteps)) continue;
    const steps: QaStep[] = [];
    for (const rawStep of rawSteps.slice(0, MAX_STEPS)) {
      const step = normalizeStep(rawStep);
      if (step) steps.push(step);
    }
    if (steps.length > 0) checks.push({ name, steps });
  }
  return checks.length > 0 ? checks : null;
}
