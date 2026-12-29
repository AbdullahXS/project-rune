import { describe, expect, it } from "vitest";
import {
  blank,
  CLEAR,
  colourAt,
  copyOf,
  draw,
  fill,
  fromHex,
  limitTo,
  line,
  PALETTES,
  type Pixels,
  paletteOf,
  roll,
  toHex,
} from "../src/index.ts";

const RED = [255, 0, 0, 255] as const;
const BLUE = [0, 0, 255, 255] as const;
/** `#` where a pixel is solid. */
const seen = (p: Pixels) =>
  Array.from({ length: p.height }, (_, y) =>
    Array.from({ length: p.width }, (_, x) => (colourAt(p, x, y)?.[3] ? "#" : ".")).join(""),
  );

describe("drawing pixels", () => {
  it("draws lines without gaps or corners, in both directions", () => {
    expect(line(0, 0, 3, 1)).toEqual([
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
    ]);
    expect(line(2, 2, 2, 2)).toEqual([[2, 2]]);
    for (const [x, y] of [
      [-7, 3],
      [2, -9],
      [5, 5],
    ] as const) {
      const all = line(0, 0, x, y);
      expect(all).toHaveLength(Math.max(Math.abs(x), Math.abs(y)) + 1);
      expect(all.at(-1)).toEqual([x, y]);
    }
  });
  it("sets whole pixels, erases, mirrors, and stops at the edge", () => {
    const p = blank(6, 4);
    draw(p, [0, 0], [2, 2], { colour: RED, size: 1, mirror: true });
    expect(seen(p)).toEqual(["#....#", ".#..#.", "..##..", "......"]);
    draw(p, [2, 2], [2, 2], { colour: CLEAR, size: 1 });
    expect(seen(p)[2]).toBe("...#..");
    draw(p, [5, 3], [5, 3], { colour: BLUE, size: 3 });
    expect(seen(p)).toEqual(["#....#", ".#..#.", "...###", "....##"]);
    expect(colourAt(p, 9, 9)).toBeNull();
  });
  it("fills what touches, or every pixel of the colour", () => {
    const p = blank(5, 3);
    draw(p, [2, 0], [2, 2], { colour: RED, size: 1 });
    const whole = copyOf(p);
    fill(p, 0, 0, BLUE);
    expect(seen(p)).toEqual(["###..", "###..", "###.."]);
    fill(whole, 0, 0, BLUE, false);
    expect(seen(whole)).toEqual(["#####", "#####", "#####"]);
    expect(colourAt(whole, 2, 1)).toEqual([...RED]);
    // The same colour again changes nothing and ends.
    fill(whole, 0, 0, BLUE);
  });
  it("fills a maze of a large picture without giving up", () => {
    const p = blank(600, 600);
    for (let x = 1; x < 600; x += 2) {
      const top = x % 4 === 1;
      draw(p, [x, top ? 0 : 1], [x, top ? 598 : 599], { colour: RED, size: 1 });
    }
    fill(p, 0, 0, BLUE);
    expect(colourAt(p, 598, 300)).toEqual([...BLUE]);
  });
  it("moves round the edges", () => {
    const p = blank(3, 2);
    draw(p, [0, 0], [0, 0], { colour: RED, size: 1 });
    expect(seen(roll(p, -1, 1))).toEqual(["...", "..#"]);
  });
  it("finds a palette and keeps to one", () => {
    const p = blank(4, 1);
    draw(p, [0, 0], [2, 0], { colour: RED, size: 1 });
    draw(p, [2, 0], [2, 0], { colour: [10, 10, 250, 255], size: 1 });
    expect(paletteOf([p])).toEqual(["#ff0000", "#0a0afa"]);
    const limited = limitTo(p, ["#0000ff", "#d00000"]);
    expect(colourAt(limited, 0, 0)).toEqual([0xd0, 0, 0, 255]);
    expect(colourAt(limited, 2, 0)).toEqual([...BLUE]);
    expect(colourAt(limited, 3, 0)).toEqual([0, 0, 0, 0]);
    expect(toHex(fromHex("#0a0afa"))).toBe("#0a0afa");
    for (const { colours } of PALETTES) expect(new Set(colours).size).toBe(colours.length);
  });
});
