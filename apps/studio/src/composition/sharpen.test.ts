import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sharpen } from "./sharpen.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Samples drawn on a device that needs `ms` for each. */
async function drawn(ms: number, stopAfter = Number.POSITIVE_INFINITY) {
  const out: number[] = [];
  const stop = sharpen(
    {} as HTMLCanvasElement,
    (n) => {
      out.push(n);
      if (out.length >= stopAfter) stop();
    },
    { preview: 4, still: 48 },
    async () => ms * (out.at(-1) as number),
  );
  await vi.advanceTimersByTimeAsync(5000);
  return out;
}

it("a quick device goes all the way, a slow one stops before it would stall", async () => {
  expect(await drawn(2)).toEqual([4, 12, 48]);
  expect(await drawn(20)).toEqual([4, 12]);
  expect(await drawn(100)).toEqual([4]);
});

it("stops when something changes", async () => {
  expect(await drawn(2, 1)).toEqual([4]);
});
