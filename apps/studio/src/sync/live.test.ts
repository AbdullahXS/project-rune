import { afterEach, describe, expect, it, vi } from "vitest";
import { createLive, type LiveEvent, type OpenStream } from "./live.ts";

/** A stream the test feeds by hand. */
function pipe() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    stream,
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}

const made: ReturnType<typeof createLive>[] = [];
function start(open: OpenStream, silenceMs = 1000) {
  const live = createLive({ open, silenceMs, retryBaseMs: 10, retryMaxMs: 40 });
  const seen: LiveEvent[] = [];
  live.subscribe((e) => seen.push(e));
  live.start();
  made.push(live);
  return { live, seen };
}
afterEach(() => {
  for (const live of made.splice(0)) live.stop();
});

describe("live updates", () => {
  it("passes events on, also when a frame arrives in pieces", async () => {
    const one = pipe();
    const { live, seen } = start(async () => one.stream);
    expect(live.isLive()).toBe(false);
    one.send('data: {"topic":"ready"}\n\ndata: {"topic":"noti');
    one.send('fications"}\n\n');
    await vi.waitFor(() => expect(seen.map((e) => e.topic)).toEqual(["resync", "notifications"]));
    expect(live.isLive()).toBe(true);
  });

  it("is not live once the stream is cut, and asks again after reconnecting", async () => {
    const first = pipe();
    const second = pipe();
    const streams = [first.stream, second.stream];
    let opened = 0;
    const { live, seen } = start(async () => streams[opened++] ?? null);
    first.send('data: {"topic":"ready"}\n\n');
    await vi.waitFor(() => expect(live.isLive()).toBe(true));
    first.end();
    await vi.waitFor(() => expect(live.isLive()).toBe(false));
    second.send('data: {"topic":"ready"}\n\n');
    await vi.waitFor(() => expect(seen.map((e) => e.topic)).toEqual(["resync", "resync"]));
  });

  it("gives up on a silent stream", async () => {
    const quiet = pipe();
    let opened = 0;
    const { live } = start(async () => (opened++ === 0 ? quiet.stream : null), 300);
    quiet.send('data: {"topic":"ready"}\n\n');
    await vi.waitFor(() => expect(live.isLive()).toBe(true));
    await vi.waitFor(() => expect(live.isLive()).toBe(false));
  });

  it("stops asking when stopped", async () => {
    const open = vi.fn(async () => null);
    const { live } = start(open);
    await vi.waitFor(() => expect(open.mock.calls.length).toBeGreaterThan(1));
    live.stop();
    const calls = open.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(open.mock.calls.length).toBe(calls);
  });
});
