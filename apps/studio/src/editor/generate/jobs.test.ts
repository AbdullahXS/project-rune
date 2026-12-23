import { afterEach, describe, expect, it, vi } from "vitest";
import type { FromWorker, ToWorker } from "./protocol.ts";

class FakeWorker {
  static made: FakeWorker[] = [];
  sent: ToWorker[] = [];
  onmessage: ((e: { data: FromWorker }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(m: ToWorker) {
    this.sent.push(m);
  }
  terminate() {}
}

const job = { type: "generate", request: {} } as never;
const load = async () => {
  vi.resetModules();
  FakeWorker.made = [];
  vi.stubGlobal("Worker", FakeWorker);
  return (await import("./jobs.ts")).runJob;
};

describe("design jobs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("answers a repeated input without asking again", async () => {
    const run = await load();
    const first = run("a", job, new AbortController().signal);
    const worker = FakeWorker.made[0]!;
    worker.onmessage!({ data: { id: (worker.sent[0] as { id: number }).id, result: [] } });
    const answer = await first;
    expect(await run("a", job, new AbortController().signal)).toBe(answer);
    expect(worker.sent).toHaveLength(1);
  });

  it("tells the worker to stop, and drops what arrives afterwards", async () => {
    const run = await load();
    const control = new AbortController();
    const settled = vi.fn();
    void run("a", job, control.signal).then(settled, settled);
    const worker = FakeWorker.made[0]!;
    const { id } = worker.sent[0] as { id: number };
    control.abort();
    expect(worker.sent[1]).toEqual({ id, cancel: true });
    worker.onmessage!({ data: { id, result: [] } });
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
  });

  it("fails the waiting jobs and starts again when the worker dies", async () => {
    const run = await load();
    const first = run("a", job, new AbortController().signal);
    FakeWorker.made[0]!.onerror!();
    await expect(first).rejects.toThrow("stopped");
    void run("b", job, new AbortController().signal);
    expect(FakeWorker.made).toHaveLength(2);
  });
});
