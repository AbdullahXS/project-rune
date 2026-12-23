import { describe, expect, it } from "vitest";
import { createLoadWatch, isSmallDevice } from "../src/load.ts";

describe("load watch", () => {
  it("ignores normal work and a single heavy moment", () => {
    const watch = createLoadWatch();
    for (let t = 0; t < 600_000; t += 1000) expect(watch.add(t, 80)).toBe(false);
    expect(watch.add(700_000, 9000)).toBe(false);
  });
  it("reports a device that keeps struggling, and stays with it", () => {
    const watch = createLoadWatch();
    let at = -1;
    for (let t = 0; t < 60_000 && at < 0; t += 500) if (watch.add(t, 300)) at = t;
    expect(at).toBeGreaterThan(5000);
    expect(at).toBeLessThan(20_000);
    expect(watch.add(900_000, 51)).toBe(true);
  });
});

it("only very small devices start with less", () => {
  expect(isSmallDevice({})).toBe(false);
  expect(isSmallDevice({ memory: 8, cores: 4 })).toBe(false);
  expect(isSmallDevice({ memory: 2, cores: 8 })).toBe(true);
  expect(isSmallDevice({ memory: 8, cores: 2 })).toBe(true);
});
