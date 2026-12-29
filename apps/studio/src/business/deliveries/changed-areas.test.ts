// @vitest-environment node
import { describe, expect, it } from "vitest";
import { changedAreas } from "./changed-areas.ts";

const WIDTH = 400;
const HEIGHT = 200;
const page = () => new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);

function paint(data: Uint8ClampedArray, x: number, y: number, w: number, h: number, value = 0) {
  for (let row = y; row < y + h; row++)
    for (let col = x; col < x + w; col++)
      data.fill(value, (row * WIDTH + col) * 4, (row * WIDTH + col) * 4 + 3);
  return data;
}

describe("where two pictures differ", () => {
  it("finds nothing in the same picture, nor in the softness of an edge", () => {
    expect(changedAreas(page(), page(), WIDTH, HEIGHT)).toEqual([]);
    expect(changedAreas(page(), paint(page(), 50, 50, 1, 60, 230), WIDTH, HEIGHT)).toEqual([]);
  });

  it("puts one frame around the letters of a line, and another around a place far away", () => {
    const after = page();
    for (const x of [40, 60, 80, 100]) paint(after, x, 40, 10, 12);
    paint(after, 340, 160, 8, 8);
    const areas = changedAreas(page(), after, WIDTH, HEIGHT);
    expect(areas).toHaveLength(2);
    const [line] = areas;
    expect((line?.x ?? 1) * WIDTH).toBeLessThanOrEqual(40);
    expect(((line?.x ?? 0) + (line?.width ?? 0)) * WIDTH).toBeGreaterThanOrEqual(110);
    expect((line?.height ?? 1) * HEIGHT).toBeLessThan(48);
  });

  it("stays inside the picture, and frames nothing when everything is new", () => {
    const corner = changedAreas(page(), paint(page(), 392, 192, 8, 8), WIDTH, HEIGHT);
    expect((corner[0]?.x ?? 0) + (corner[0]?.width ?? 0)).toBeLessThanOrEqual(1);
    expect(changedAreas(page(), paint(page(), 0, 0, WIDTH, HEIGHT), WIDTH, HEIGHT)).toEqual([]);
  });
});
