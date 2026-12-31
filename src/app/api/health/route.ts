import { NextResponse } from "next/server";
import {
  isBackendSandboxConfigured,
  warmBackendSandbox,
} from "@/lib/backend-sandbox";
import { getDb } from "@/lib/db";
import { isLlmConfigured } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  // Health probes also warm the independent sandbox while the main service is
  // already awake, reducing the chance of a cold sandbox during rollback/share.
  warmBackendSandbox();
  let database = false;
  try {
    const db = await getDb();
    await db.execute("SELECT 1");
    database = true;
  } catch (error) {
    console.error("[health:db]", error);
  }

  const ok = database;
  return NextResponse.json(
    {
      ok,
      database,
      llmConfigured: isLlmConfigured(),
      sandboxConfigured: isBackendSandboxConfigured(),
      mock: process.env.LLM_MOCK === "1",
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 500, headers: { "Cache-Control": "no-store" } },
  );
}
