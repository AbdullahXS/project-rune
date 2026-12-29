import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetFile } from "./file.ts";
import type { Order } from "./order.ts";

interface Film {
  name: string;
  signal: AbortSignal;
  onProgress(done: number, total: number): void;
  end(): void;
  fail(error: unknown): void;
}
const films: Film[] = [];
const release = vi.fn();
vi.mock("../engine.ts", () => ({
  loadEngine: async () => ({
    writeVideo: (request: { doc: { name: string } } & Omit<Film, "name" | "end" | "fail">) =>
      new Promise<string>((done, fail) => {
        films.push({
          ...request,
          name: request.doc.name,
          end: () => done("video/mp4"),
          fail,
        });
        request.signal.addEventListener("abort", () => fail(request.signal.reason));
      }),
  }),
}));
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({ blobs: { holdForEditor: () => release } }),
}));

const { dismiss, enqueue, exportsOpen, useExports } = await import("./queue.ts");
const { summary, timeLeft } = await import("./ExportsButton.tsx");

const order = (name: string) =>
  ({
    doc: { name },
    compositionId: "k",
    name: `${name}.mp4`,
    scale: 1,
    fps: 30,
    what: { kind: "video", format: "mp4-h264", quality: "high" },
  }) as unknown as Order;
const file = () => ({
  write: vi.fn(async () => {}),
  restart: vi.fn(async () => {}),
  finish: vi.fn(async () => true),
  discard: vi.fn(async () => {}),
});
const states = () => useExports.getState().jobs.map((j) => `${j.order.name} ${j.state}`);
const settle = () => new Promise((done) => setTimeout(done, 5));

describe("exports", () => {
  beforeEach(async () => {
    for (const { id } of useExports.getState().jobs) dismiss(id);
    await settle();
    films.length = 0;
    release.mockClear();
  });

  it("are made one after another, and keep the files they need", async () => {
    const [a, b] = [file(), file()];
    enqueue(order("a"), a);
    enqueue(order("b"), b);
    await settle();
    expect(states()).toEqual(["a.mp4 working", "b.mp4 waiting"]);
    expect(films).toHaveLength(1);
    films[0]?.onProgress(30, 120);
    expect(summary(useExports.getState().jobs)).toBe("25 % · 1 more");
    films[0]?.end();
    await settle();
    expect(a.finish).toHaveBeenCalledWith("video/mp4");
    expect(states()).toEqual(["a.mp4 done", "b.mp4 working"]);
    expect(release).not.toHaveBeenCalled();
    films[1]?.end();
    await settle();
    expect(exportsOpen()).toBe(false);
    expect(summary(useExports.getState().jobs)).toBe("Saved");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("can be cancelled while made or waiting, and the next goes on", async () => {
    const all = [file(), file(), file()];
    const ids = all.map((f, i) => enqueue(order(`${i}`), f as TargetFile));
    await settle();
    dismiss(ids[1] as number);
    dismiss(ids[0] as number);
    await settle();
    expect(films.map((f) => f.name)).toEqual(["0", "2"]);
    expect(states()).toEqual(["2.mp4 working"]);
    expect(all.map((f) => f.discard.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it("say why one failed, and the next goes on", async () => {
    const a = file();
    enqueue(order("a"), a);
    enqueue(order("b"), file());
    await settle();
    films[0]?.fail(new DOMException("", "QuotaExceededError"));
    await settle();
    expect(states()).toEqual(["a.mp4 failed", "b.mp4 working"]);
    expect(useExports.getState().jobs[0]?.message).toMatch(/not enough free space/);
    expect(a.discard).toHaveBeenCalled();
    films[1]?.end();
    await settle();
    expect(summary(useExports.getState().jobs)).toBe("Not saved");
  });

  it("tell how long it takes only when that is known", () => {
    const at = (done: number, now: number) => timeLeft({ done, total: 100, since: 0 }, now);
    expect(at(1, 60_000)).toBeNull();
    expect(at(50, 1000)).toBeNull();
    expect(at(50, 20_000)).toBe("20 s left");
    expect(at(10, 60_000)).toBe("9 min left");
    expect(at(10, 3_600_000)).toBe("9.0 h left");
  });
});
