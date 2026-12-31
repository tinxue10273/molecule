import { z } from "zod";
import { envInt } from "./env";
import {
  MAX_STORAGE_ENTRIES,
  MAX_STORAGE_KEY_CHARS,
  MAX_STORAGE_VALUE_CHARS,
} from "./limits";

export const MAX_PROMPT_CHARS = envInt("MAX_PROMPT_CHARS", 4000);

export const promptSchema = z
  .string()
  .trim()
  .min(2, "描述再具体一点")
  .max(MAX_PROMPT_CHARS, `需求最多 ${MAX_PROMPT_CHARS} 个字符`);

export const createProjectSchema = z.object({ prompt: promptSchema });

export const generateSchema = z.object({ prompt: promptSchema });

export const restoreSchema = z.object({
  versionId: z.string().min(1).max(80),
});

export const shareSchema = z.object({
  action: z.enum(["publish", "unpublish", "settings"]),
  sharedWrites: z.boolean().optional(),
});

export const storageSchema = z.object({
  entries: z
    .array(
      z.tuple([
        z.string().min(1).max(MAX_STORAGE_KEY_CHARS),
        z.string().max(MAX_STORAGE_VALUE_CHARS),
      ]),
    )
    .max(MAX_STORAGE_ENTRIES),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "请求参数不合法";
}
