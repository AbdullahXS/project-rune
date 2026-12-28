import { describe, expect, it } from "vitest";
import {
  editLength,
  formatLength,
  formatScale,
  parseAngle,
  parseLength,
  parseNumber,
  parseScale,
} from "../src/index.ts";

describe("typed lengths", () => {
  it.each([
    ["120", "mm", 120],
    ["2ft 3in", "mm", 685.8],
    ["2' 3\"", "mm", 685.8],
    ["2' 3", "ft", 685.8],
    ["1' 6 1/2\"", "mm", 469.9],
    ["1'6½\"", "mm", 469.9],
    ["2'-3 1/2\"", "mm", 698.5],
    ["2ft - 3in", "mm", 533.4],
    ["3/4in", "mm", 19.05],
    ["3/4", "in", 19.05],
    ["6 1/2", "in", 165.1],
    ["120/3mm", "mm", 40],
    ["120/3mm", "m", 40],
    ["120/3", "cm", 400],
    ["(2m - 40) / 4", "mm", 490],
    ["2m + 5", "cm", 2050],
    ["3 × 600", "mm", 1800],
    ["3x600", "mm", 1800],
    ["2,5cm", "mm", 25],
    ["1,250.5", "mm", 1250.5],
    ["1,250,000", "mm", 1250000],
    ["-15", "mm", -15],
    ["2*(1ft + 1in)", "mm", 660.4],
    [".5m", "mm", 500],
    ["10m/4", "mm", 2500],
  ] as const)("%s in %s", (text, unit, mm) => {
    expect(parseLength(text, unit)).toBeCloseTo(mm, 9);
  });
  it.each(["", "abc", "2 3", "4/0", "2m*3m", "((3)", "3)", "2ft 3in 4", "1e999", "12mm 5"])(
    "refuses %j",
    (text) => expect(parseLength(text, "mm")).toBeNull(),
  );
  it("reads its own fields back without loss", () => {
    for (const unit of ["mm", "cm", "m", "in", "ft"] as const) {
      for (const mm of [0, 0.1, 25.4, 685.8, 1234.5, 98765.4, -304.8 * 3.5]) {
        expect(parseLength(editLength(mm, unit), unit)).toBeCloseTo(mm, 2);
      }
    }
  });
  it("adds a thousand sixteenths of an inch to exactly 62.5 inches", () => {
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += parseLength("1/16in", "mm") as number;
    expect(Math.abs(sum - 62.5 * 25.4)).toBeLessThan(1e-9);
  });
  it("knows angles and plain numbers", () => {
    expect(parseAngle("360/7°")).toBeCloseTo(360 / 7, 12);
    expect(parseAngle("12°30'")).toBe(12.5);
    expect(parseAngle("-12d 30' 36\"")).toBeCloseTo(-12.51, 12);
    expect(parseNumber("3*4")).toBe(12);
  });
});

describe("shown lengths", () => {
  it("rounds feet and inches over the foot", () => {
    const ft = { unit: "ft", precision: 4 } as const;
    expect(formatLength(685.8, ft)).toBe("2'-3\"");
    expect(formatLength(469.9, ft)).toBe("1'-6 1/2\"");
    expect(formatLength(304.79, ft)).toBe("1'-0\"");
    expect(formatLength(-0.001, ft)).toBe("0'-0\"");
  });
  it("shows metric values without idle zeros", () => {
    expect(formatLength(1250, { unit: "mm", precision: 2 })).toBe("1250");
    expect(formatLength(1250.456, { unit: "mm", precision: 2 })).toBe("1250.46");
    expect(formatLength(3405, { unit: "m", precision: 2 }, true)).toBe("3.4 m");
  });
  it("reads and writes scales", () => {
    expect(parseScale("1:50")).toBe(50);
    expect(parseScale("2:1")).toBe(0.5);
    expect(parseScale("1/4\" = 1'")).toBe(48);
    expect(parseScale('1/4" = 1\'-0"')).toBe(48);
    expect(parseScale("1:0")).toBeNull();
    expect(formatScale(48, "ft")).toBe('1/4" = 1\'-0"');
    expect(formatScale(0.5)).toBe("2:1");
    expect(formatScale(50)).toBe("1:50");
  });
});
