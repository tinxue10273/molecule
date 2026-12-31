import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Studio } from "@/components/studio/Studio";
import { warmBackendSandbox } from "@/lib/backend-sandbox";
import { getProjectDetail } from "@/lib/projects";
import { readVisitorId } from "@/lib/session";
import { MAX_PROMPT_CHARS } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "创作工作台",
  robots: { index: false, follow: false },
};

export default async function StudioPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ autostart?: string | string[] }>;
}) {
  warmBackendSandbox();
  const { id } = await params;
  const visitorId = await readVisitorId();
  if (!visitorId) notFound();

  const detail = await getProjectDetail(id, visitorId).catch((error: unknown) => {
    console.error("[studio:load]", error);
    return null;
  });
  if (!detail) notFound();

  const query = await searchParams;
  const rawAutostart = Array.isArray(query.autostart)
    ? query.autostart[0]
    : query.autostart;
  const autostart = rawAutostart === "1";

  return (
    <Studio
      initial={detail}
      autostart={autostart}
      maxPromptChars={MAX_PROMPT_CHARS}
    />
  );
}
