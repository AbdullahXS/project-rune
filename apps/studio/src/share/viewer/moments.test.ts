// @vitest-environment node
import { describe, expect, it } from "vitest";
import { between, clock, frameOf, lanesOf, marksAt, momentText } from "./moments.ts";

describe("moments of a film", () => {
  it("are written the way a player shows them", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(7_999)).toBe("0:07");
    expect(clock(750_000)).toBe("12:30");
    expect(clock(3_723_000)).toBe("1:02:03");
    expect(frameOf(7_480, 25)).toBe(12);
    expect(frameOf(1_000, 25)).toBe(0);
  });

  it("are one point or a range, whichever end was set first", () => {
    expect(between(4000, 4000)).toEqual({ start_ms: 4000, end_ms: null });
    expect(between(9000.4, 4000)).toEqual({ start_ms: 4000, end_ms: 9000 });
    expect(momentText(between(9000, 4000))).toBe("0:04 to 0:09");
    expect(momentText(between(4000, 4000))).toBe("0:04");
  });

  it("are current for their range, and a single one for a second", () => {
    const marks = [between(1000, 1000), between(1500, 5000)];
    expect(marksAt(marks, 1000)).toEqual([marks[0]]);
    expect(marksAt(marks, 1800)).toEqual(marks);
    expect(marksAt(marks, 5001)).toEqual([]);
  });

  it("stand above one another where one would cover the other", () => {
    const at = (...times: number[]) => times.map((t) => between(t, t));
    expect(lanesOf(at(1000, 1000, 2500), 3000)).toEqual([0, 1, 0]);
    // In the order of time, whatever the order they were written in.
    expect(lanesOf(at(1100, 1000), 3000)).toEqual([1, 0]);
    expect(lanesOf([], 3000)).toEqual([]);
    expect(Math.max(...lanesOf(at(...Array(9).fill(500)), 3000))).toBe(3);
  });
});
