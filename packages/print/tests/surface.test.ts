import { readFileSync } from "node:fs";
import { create, type Font } from "fontkit";
import { describe, expect, it } from "vitest";
import { outline } from "../src/fonts.ts";
import type { PathOp } from "../src/pdf/scene.ts";
import { oneSurface, turnsOf } from "../src/pdf/surface.ts";

const box = (x: number, y: number, w: number, h: number): PathOp[] => [
  ["M", x, y],
  ["L", x + w, y],
  ["L", x + w, y + h],
  ["L", x, y + h],
  ["Z"],
];
const back = (x: number, y: number, w: number, h: number): PathOp[] => [
  ["M", x, y],
  ["L", x, y + h],
  ["L", x + w, y + h],
  ["L", x + w, y],
  ["Z"],
];

/** Points that are filled before and not after, or that some readers would leave empty. */
function wrong(before: readonly PathOp[], after: readonly PathOp[], fine = 60): number[][] {
  const [was, now] = [turnsOf(before), turnsOf(after)];
  const at = before.flatMap((op) => op.slice(1) as number[]);
  const xs = at.filter((_, i) => i % 2 === 0);
  const ys = at.filter((_, i) => i % 2 === 1);
  const [left, low] = [Math.min(...xs), Math.min(...ys)];
  const [wide, high] = [Math.max(...xs) - left, Math.max(...ys) - low];
  const points: number[][] = [];
  for (let i = 0; i < fine; i++) {
    for (let j = 0; j < fine; j++) {
      const x = left + ((i + 0.513) / fine) * wide;
      const y = low + ((j + 0.487) / fine) * high;
      const n = now(x, y);
      if ((was(x, y) !== 0) !== (n !== 0) || Math.abs(n) > 1) points.push([x, y]);
    }
  }
  return points;
}

describe("letters as one surface", () => {
  it("joins a stem and its bar", () => {
    const t = [...box(40, 0, 20, 100), ...box(0, 60, 100, 20)];
    expect(turnsOf(t)(50, 70)).toBe(2);
    const made = oneSurface(t);
    expect(made.filter((op) => op[0] === "M")).toHaveLength(1);
    expect(made.filter((op) => op[0] === "L").length).toBeGreaterThanOrEqual(11);
    expect(wrong(t, made)).toEqual([]);
  });

  it("keeps holes, curves, and edges that lie on each other", () => {
    const o: PathOp[] = [
      ["M", 100, 50],
      ["C", 100, 77.6, 77.6, 100, 50, 100],
      ["C", 22.4, 100, 0, 77.6, 0, 50],
      ["C", 0, 22.4, 22.4, 0, 50, 0],
      ["C", 77.6, 0, 100, 22.4, 100, 50],
      ["Z"],
      ...back(30, 30, 40, 40),
    ];
    expect(oneSurface(o)).toEqual(o);
    const crossed = [...o, ...box(-20, 45, 140, 10)];
    const made = oneSurface(crossed);
    expect(made.filter((op) => op[0] === "M")).toHaveLength(3);
    expect(made.some((op) => op[0] === "C")).toBe(true);
    // Points are judged by chords, so those within a hair of the round edge count for nothing.
    const off = ([x, y]: number[]) => Math.abs(Math.hypot(x! - 50, y! - 50) - 50);
    expect(wrong(crossed, made).filter((p) => off(p) > 0.1)).toEqual([]);

    const touching = [...box(0, 0, 50, 100), ...box(50, 0, 50, 60), ...box(20, 0, 30, 100)];
    expect(wrong(touching, oneSurface(touching))).toEqual([]);
  });

  it("changes nothing in the look of a real font", () => {
    const file =
      "node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff2";
    const font = create(readFileSync(new URL(`../${file}`, import.meta.url)) as Buffer) as Font;
    let merged = 0;
    for (const char of "السلامعليكمكيفحالكاليومبتثجحخدذرزسشصضطظعغفقكلمنهوي") {
      const path = outline(font.glyphForCodePoint(char.codePointAt(0)!));
      const made = oneSurface(path);
      if (made.length !== path.length) merged++;
      // A point may lie on an edge.
      expect(wrong(path, made, 30).length, char).toBeLessThanOrEqual(1);
    }
    process.stdout.write(`measured: ${merged} letters merged\n`);
  });
});
