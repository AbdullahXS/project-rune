import { LengthSchema, RadiusValueSchema, SpaceValueSchema } from "@rune/document";
import { describe, expect, it } from "vitest";
import { calculate, parseLength, parseNumber, stepLength, stepNumber } from "./units.ts";

const size = { schema: LengthSchema, allowAuto: true };
const space = { schema: SpaceValueSchema };
const ok = (v: unknown) => ({ ok: true, value: v });

describe("parseLength", () => {
  it("accepts numbers, units and auto", () => {
    expect(parseLength("24", size)).toEqual(ok(24));
    expect(parseLength("24px", size)).toEqual(ok(24));
    expect(parseLength(" 2REM ", size)).toEqual(ok("2rem"));
    expect(parseLength("50%", size)).toEqual(ok("50%"));
    expect(parseLength("1.50rem", size)).toEqual(ok("1.5rem"));
    expect(parseLength("auto", size)).toEqual(ok("auto"));
    expect(parseLength("100dvh", size)).toEqual(ok("100dvh"));
  });
  it("respects rules", () => {
    expect(parseLength("auto", space).ok).toBe(false);
    expect(parseLength("-4", space).ok).toBe(false);
    expect(parseLength("-4", { ...space, allowNegative: true })).toEqual(ok(-4));
    expect(parseLength("5vw", { schema: RadiusValueSchema, units: ["px", "%", "rem"] }).ok).toBe(
      false,
    );
    expect(parseLength("999999", size).ok).toBe(false);
  });
  it.each([
    "",
    "   ",
    "expression(alert(1))",
    "url(http://x)",
    "24px;color:red",
    "24px; }",
    "calc(1px+2px)",
    "var(--x)",
    "1e3",
    "24 px 8px",
    "javascript:1",
    "24pt",
    "--5",
    "NaN",
    "Infinity",
  ])("rejects %j", (input) => {
    expect(parseLength(input, size).ok).toBe(false);
  });
});

describe("stepLength", () => {
  it("steps by 1 and 10 keeping the unit", () => {
    expect(stepLength("24", 1, false, space)).toEqual(ok(25));
    expect(stepLength("2rem", 1, true, space)).toEqual(ok("12rem"));
    expect(stepLength("", 1, false, space)).toEqual(ok(1));
    expect(stepLength("auto", -1, false, { ...space, allowNegative: true })).toEqual(ok(-1));
  });
  it("does not go negative when disallowed", () => {
    expect(stepLength("0", -1, false, space)).toEqual(ok(0));
  });
});

describe("parseNumber / stepNumber", () => {
  const r = { min: 6, max: 400 };
  it("validates range and shape", () => {
    expect(parseNumber("16", r)).toEqual(ok(16));
    expect(parseNumber("5", r).ok).toBe(false);
    expect(parseNumber("401", r).ok).toBe(false);
    expect(parseNumber("1.5", { ...r, int: true }).ok).toBe(false);
    expect(parseNumber("16px", r).ok).toBe(false);
    expect(parseNumber("1;2", r).ok).toBe(false);
    expect(parseNumber("350", { min: 100, max: 900, multipleOf: 100 }).ok).toBe(false);
  });
  it("steps and clamps", () => {
    expect(stepNumber("16", 1, false, 1, r)).toEqual(ok(17));
    expect(stepNumber("16", 1, true, 1, r)).toEqual(ok(26));
    expect(stepNumber("6", -1, false, 1, r)).toEqual(ok(6));
    expect(stepNumber("1.2", 1, false, 0.1, { min: 0.5, max: 4 })).toEqual(ok(1.3));
  });
});

describe("calculate", () => {
  it("works out sums and leaves everything else as typed", () => {
    expect(calculate("240+8*2")).toBe("256");
    expect(calculate("(100 - 4) / 3%")).toBe("32%");
    expect(calculate("-4*2px")).toBe("-8px");
    for (const text of ["24", "-24px", "24+", "1/0", "abc", "(1+2", "auto"]) {
      expect(calculate(text)).toBe(text);
    }
  });
});
