import { createHash } from "node:crypto";
import { getDb } from "./db";
import { envInt } from "./env";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export type QuotaResult = { ok: true } | { ok: false; message: string };

export function requestIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || null;
}

/**
 * Small database-backed budget so a public demo cannot burn the model key.
 * Limits are intentionally generous for a real person, tight for abuse.
 */
export async function consumeGenerationQuota(params: {
  visitorId: string;
  ip: string | null;
}): Promise<QuotaResult> {
  const db = await getDb();
  const now = Date.now();
  const hourStart = Math.floor(now / HOUR) * HOUR;
  const dayStart = Math.floor(now / DAY) * DAY;

  const checks: Array<{
    key: string;
    windowStart: number;
    limit: number;
    message: string;
  }> = [
    {
      key: `visitor:${params.visitorId}`,
      windowStart: dayStart,
      limit: envInt("GENERATION_LIMIT_PER_VISITOR_DAY", 30),
      message: "你今天已经生成了很多应用，明天再来继续吧。",
    },
    {
      key: "global",
      windowStart: dayStart,
      limit: envInt("GENERATION_LIMIT_GLOBAL_DAY", 300),
      message: "今日公开 Demo 的生成额度已用完，请稍后再试。",
    },
  ];

  if (params.ip) {
    const ipHash = createHash("sha256").update(params.ip).digest("hex").slice(0, 24);
    checks.push({
      key: `ip:${ipHash}`,
      windowStart: hourStart,
      limit: envInt("GENERATION_LIMIT_PER_IP_HOUR", 15),
      message: "这个网络刚才生成了很多应用，请稍后再试。",
    });
  }

  for (const check of checks) {
    const result = await db.execute({
      sql: "SELECT count FROM usage_counters WHERE key = ? AND window_start = ?",
      args: [check.key, check.windowStart],
    });
    const count = Number(result.rows[0]?.count ?? 0);
    if (count >= check.limit) {
      return { ok: false, message: check.message };
    }
  }

  for (const check of checks) {
    await db.execute({
      sql: `INSERT INTO usage_counters (key, window_start, count)
            VALUES (?, ?, 1)
            ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1`,
      args: [check.key, check.windowStart],
    });
  }

  // Best-effort pruning of old windows.
  await db
    .execute({
      sql: "DELETE FROM usage_counters WHERE window_start < ?",
      args: [now - 2 * DAY],
    })
    .catch(() => undefined);

  return { ok: true };
}
