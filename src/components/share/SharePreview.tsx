"use client";

import { useEffect, useRef } from "react";
import {
  MAX_STORAGE_ENTRIES,
  MAX_STORAGE_KEY_CHARS,
  MAX_STORAGE_VALUE_CHARS,
} from "@/lib/limits";
import { IFRAME_SANDBOX } from "@/lib/sandbox";

export function SharePreview({
  token,
  title,
  allowWrites,
}: {
  token: string;
  title: string;
  allowWrites: boolean;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!allowWrites) return;

    const queue: {
      pending: Array<[string, string]> | null;
      saving: boolean;
    } = { pending: null, saving: false };

    async function flush() {
      if (queue.saving || !queue.pending) return;
      const entries = queue.pending;
      queue.pending = null;
      queue.saving = true;
      try {
        await fetch(`/api/share/${encodeURIComponent(token)}/storage`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries }),
          cache: "no-store",
        });
      } catch {
        // A visitor's write failure must not break the read-only experience.
      } finally {
        queue.saving = false;
        if (queue.pending) void flush();
      }
    }

    function onMessage(event: MessageEvent) {
      if (
        !iframeRef.current ||
        event.source !== iframeRef.current.contentWindow
      ) {
        return;
      }
      const data = event.data as {
        source?: string;
        type?: string;
        entries?: unknown;
      } | null;
      if (!data || data.source !== "molecule-runtime") return;
      if (data.type !== "storage" || !Array.isArray(data.entries)) return;

      const entries: Array<[string, string]> = [];
      for (const item of data.entries) {
        if (!Array.isArray(item) || item.length !== 2) return;
        const [key, value] = item;
        if (
          typeof key !== "string" ||
          typeof value !== "string" ||
          key.length === 0 ||
          key.length > MAX_STORAGE_KEY_CHARS ||
          value.length > MAX_STORAGE_VALUE_CHARS
        ) {
          return;
        }
        entries.push([key, value]);
        if (entries.length > MAX_STORAGE_ENTRIES) return;
      }
      queue.pending = entries;
      void flush();
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [allowWrites, token]);

  return (
    <div className="relative min-h-0 flex-1 bg-canvas">
      <iframe
        ref={iframeRef}
        src={`/api/share/${encodeURIComponent(token)}/preview`}
        title={title}
        sandbox={IFRAME_SANDBOX}
        allow="clipboard-write"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full border-0 bg-white"
      />
    </div>
  );
}
