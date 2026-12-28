import { afterEach, describe, expect, it, vi } from "vitest";
import { readModel } from "../src/check.ts";
import { createLocalAi } from "../src/client.ts";
import { reasonOf } from "../src/errors.ts";
import { MODELS, type Model, modelById } from "../src/models.ts";
import type { FromWorker, ToWorker } from "../src/protocol.ts";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: FromWorker }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault(): void }) => void) | null = null;
  sent: ToWorker[] = [];
  ended = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: ToWorker) {
    this.sent.push(m);
  }
  terminate() {
    this.ended = true;
  }
  answer(m: object) {
    this.onmessage?.({ data: { id: this.sent.at(-1)?.id, ...m } as FromWorker });
  }
}
const shelf = { get: async (f: { bytes: number }) => ({ size: f.bytes }) as Blob };
const make = (idle = 1000) =>
  createLocalAi({ worker: () => new FakeWorker() as unknown as Worker, shelf, idle });
const input = { picture: new Blob(), factor: 2 as const };
const turn = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const latest = () => FakeWorker.all.at(-1) as FakeWorker;

afterEach(() => {
  FakeWorker.all = [];
  vi.useRealTimers();
});

describe("the interface's side", () => {
  it("says which tool lacks its model, without starting anything", async () => {
    const ai = createLocalAi({
      worker: () => new FakeWorker() as unknown as Worker,
      shelf: { get: async () => null },
    });
    await expect(ai.run("enlarge", input)).rejects.toMatchObject({ reason: "missing" });
    expect(FakeWorker.all).toHaveLength(0);
  });

  it("runs one job after the other and frees the memory when nobody asks any more", async () => {
    vi.useFakeTimers();
    const ai = make();
    const shares: number[] = [];
    const first = ai.run("enlarge", input, { onProgress: (_, s) => shares.push(s) });
    const second = ai.run("enlarge", input);
    await turn();
    expect(latest().sent).toHaveLength(1);
    latest().answer({ stage: "working", share: 0.5 });
    latest().answer({ out: "a" });
    expect(await first).toBe("a");
    expect(shares).toEqual([0.5]);
    await turn();
    expect(latest().sent).toHaveLength(2);
    latest().answer({ out: "b" });
    expect(await second).toBe("b");
    expect(latest().ended).toBe(false);
    vi.advanceTimersByTime(1001);
    expect(latest().ended).toBe(true);
    expect(FakeWorker.all).toHaveLength(1);
  });

  it("stops at once when cancelled, and works again afterwards", async () => {
    const ai = make();
    const stop = new AbortController();
    const job = ai.run("enlarge", input, { signal: stop.signal });
    await turn();
    stop.abort();
    await expect(job).rejects.toMatchObject({ reason: "cancelled" });
    expect(latest().ended).toBe(true);
    const next = ai.run("enlarge", input);
    await turn();
    expect(FakeWorker.all).toHaveLength(2);
    latest().answer({ out: "ok" });
    expect(await next).toBe("ok");
    ai.release();
    expect(latest().ended).toBe(true);
  });

  it("does not start a job that was cancelled while it waited", async () => {
    const ai = make();
    const stop = new AbortController();
    const first = ai.run("enlarge", input);
    const second = ai.run("enlarge", input, { signal: stop.signal });
    await turn();
    stop.abort();
    latest().answer({ out: "a" });
    await first;
    await expect(second).rejects.toMatchObject({ reason: "cancelled" });
    expect(latest().sent).toHaveLength(1);
  });

  it("replaces a worker that crashed or ran out of memory", async () => {
    const ai = make();
    const job = ai.run("enlarge", input);
    await turn();
    latest().onerror?.({ message: "Out of memory", preventDefault() {} });
    await expect(job).rejects.toMatchObject({ reason: "memory" });
    const next = ai.run("enlarge", input);
    await turn();
    latest().answer({ reason: "memory", detail: "std::bad_alloc" });
    await expect(next).rejects.toMatchObject({ reason: "memory" });
    expect(FakeWorker.all).toHaveLength(2);
    expect(latest().ended).toBe(true);
  });
});

describe("model files", () => {
  it("are used only when size and hash are those of the list", async () => {
    const bytes = new TextEncoder().encode("a model");
    const sha256 = "0".repeat(64);
    const file = { name: "m", bytes: bytes.length, sha256, origin: "" };
    await expect(readModel(new Blob([bytes]), file)).rejects.toMatchObject({ reason: "damaged" });
    const real = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    expect(await readModel(new Blob([bytes]), { ...file, sha256: real })).toEqual(bytes);
    await expect(
      readModel(new Blob([bytes, "x"]), { ...file, sha256: real }),
    ).rejects.toMatchObject({ reason: "damaged" });
  });

  it("are named once, over https, with a licence that allows passing them on", () => {
    const files = (MODELS as readonly Model[]).flatMap((m) => m.files);
    expect(new Set(files.map((f) => f.sha256)).size).toBe(files.length);
    expect(new Set(files.map((f) => f.name)).size).toBe(files.length);
    for (const f of files) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(f.origin).toMatch(
        /^https:\/\/(huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}|github\.com)\//,
      );
      expect(f.name).toMatch(/\.(onnx|json)$/);
    }
    for (const m of MODELS) {
      expect(["MIT", "Apache-2.0", "BSD-3-Clause"]).toContain(m.licence);
      expect(modelById(m.id)).toBe(m);
    }
  });
});

it("tells memory, missing support and faults apart", () => {
  expect(reasonOf(new Error("std::bad_alloc"))).toBe("memory");
  expect(reasonOf(new RangeError("Array buffer allocation failed"))).toBe("memory");
  expect(reasonOf(183746)).toBe("memory");
  expect(reasonOf(new Error("no available backend found"))).toBe("unsupported");
  expect(reasonOf(new Error("Invalid model"))).toBe("failed");
});
