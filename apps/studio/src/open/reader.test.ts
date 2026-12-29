import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Locked, NotOpened, Reader, Stopped } from "./reader.ts";

class Fake {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  sent: { id: number }[] = [];
  terminate = vi.fn();
  postMessage(m: { id: number }) {
    this.sent.push(m);
  }
  say(data: unknown) {
    this.onmessage?.({ data });
  }
}
let fake: Fake;
let reader: Reader<{ kind: string }>;
beforeEach(() => {
  vi.useFakeTimers();
  fake = new Fake();
  reader = new Reader(fake as unknown as Worker, 60);
});
afterEach(() => {
  vi.useRealTimers();
});

it("answers, reports how far it is, and gives reasons", async () => {
  const seen: number[] = [];
  const first = reader.ask({ kind: "a" }, (n) => seen.push(n));
  fake.say({ id: 1, done: 3 });
  fake.say({ id: 1, ok: true, value: 7 });
  expect(await first).toBe(7);
  expect(seen).toEqual([3]);
  const locked = reader.ask({ kind: "b" });
  fake.say({ id: 2, ok: false, message: "Locked.", password: "wrong" });
  await expect(locked).rejects.toMatchObject({ name: "Locked", wrong: true });
  await expect(locked).rejects.toBeInstanceOf(Locked);
  const fault = reader.ask({ kind: "c" });
  fake.say({ id: 3, ok: false });
  await expect(fault).rejects.toThrow("Something in this file could not be read.");
});

it("stops one that is silent, but not one that is at work", async () => {
  const slow = reader.ask({ kind: "a" });
  vi.advanceTimersByTime(50_000);
  fake.say({ id: 1, done: 1 });
  vi.advanceTimersByTime(50_000);
  expect(fake.terminate).not.toHaveBeenCalled();
  vi.advanceTimersByTime(10_001);
  await expect(slow).rejects.toBeInstanceOf(NotOpened);
  expect(fake.terminate).toHaveBeenCalled();
  await expect(reader.ask({ kind: "b" })).rejects.toBeInstanceOf(NotOpened);
});

it("does not watch while nothing is asked, and can be stopped", async () => {
  vi.advanceTimersByTime(600_000);
  expect(fake.terminate).not.toHaveBeenCalled();
  const asked = reader.ask({ kind: "a" });
  reader.stop();
  await expect(asked).rejects.toBeInstanceOf(Stopped);
});
