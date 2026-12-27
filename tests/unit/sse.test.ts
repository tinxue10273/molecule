import { describe, expect, it } from "vitest";
import { readSseStream, type SseEvent } from "@/lib/sse";

function singleByteChunks(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const parts = Array.from(bytes, (value) => new Uint8Array([value]));
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

function textStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events: SseEvent[] = [];
  await readSseStream(stream, (event) => events.push(event));
  return events;
}

describe("readSseStream", () => {
  it("parses events across single-byte chunks and ignores heartbeat comments", async () => {
    const text =
      ": ping\n\n" +
      'event: step\ndata: {"step":"plan","status":"running"}\n\n' +
      'event: delta\ndata: {"text":"你好"}\n\n' +
      'event: error\ndata: {"message":"boom"}\n\n';
    const events = await collect(
      singleByteChunks(new TextEncoder().encode(text)),
    );

    expect(events).toEqual([
      { event: "step", data: { step: "plan", status: "running" } },
      { event: "delta", data: { text: "你好" } },
      { event: "error", data: { message: "boom" } },
    ]);
  });

  it("normalizes CRLF line endings", async () => {
    const text = 'event: done\r\ndata: {"version":{"id":"v1"}}\r\n\r\n';
    const events = await collect(textStream(text));
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      event: "done",
      data: { version: { id: "v1" } },
    });
  });

  it("processes a final event without a trailing blank line", async () => {
    const events = await collect(
      textStream('event: delta\ndata: {"text":"tail"}'),
    );
    expect(events).toEqual([{ event: "delta", data: { text: "tail" } }]);
  });

  it("joins multi-line data fields", async () => {
    const events = await collect(
      textStream('event: delta\ndata: {"text":\ndata: "hi"}\n\n'),
    );
    expect(events).toEqual([{ event: "delta", data: { text: "hi" } }]);
  });

  it("ignores malformed JSON and events without data", async () => {
    const text =
      ": keepalive\n\n" +
      "event: step\ndata: not-json\n\n" +
      "event: noop\n\n" +
      'event: delta\ndata: {"text":"ok"}\n\n';
    const events = await collect(textStream(text));
    expect(events).toEqual([{ event: "delta", data: { text: "ok" } }]);
  });

  it("propagates stream errors", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("network down"));
      },
    });
    await expect(readSseStream(stream, () => {})).rejects.toThrow("network down");
  });
});
