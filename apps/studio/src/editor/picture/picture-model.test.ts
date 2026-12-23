import { describe, expect, it } from "vitest";
import { masks } from "./masks.ts";
import {
  applyLook,
  brandLooks,
  cropTo,
  dragRatio,
  filterCss,
  focalPoint,
  LOOKS,
  lookStrength,
  sameFilter,
  withFilter,
} from "./picture-model.ts";
import { adjustPixels } from "./pixels.ts";

describe("picture settings", () => {
  it("stores only what differs from the original", () => {
    expect(withFilter(undefined, "brightness", 1.2)).toEqual({ brightness: 1.2 });
    expect(withFilter({ brightness: 1.2 }, "brightness", 1)).toBeUndefined();
    expect(withFilter({ blur: 2 }, "grayscale", 0)).toEqual({ blur: 2 });
  });

  it("recognises a look and keeps the focal point inside the picture", () => {
    expect(sameFilter(undefined, LOOKS[0]!.filter)).toBe(true);
    expect(sameFilter({ grayscale: 1, contrast: 1.1 }, LOOKS[3]!.filter)).toBe(true);
    expect(filterCss({})).toBe("none");
    expect(focalPoint(-4, 101.6)).toEqual({ x: 0, y: 100 });
  });

  it("reads the strength of a look back from its values and keeps what is the person's own", () => {
    const cutout = { color: "#ffffff", tolerance: 20, soft: 10 };
    const colours = {
      a: { value: "#3355ff", role: "accent" },
      b: { value: "#ffffff" },
      c: { value: "#111111" },
    };
    for (const look of [...LOOKS.slice(1), ...brandLooks(colours)]) {
      for (const strength of [0.3, 1]) {
        const now = applyLook({ filter: { blur: 3 }, adjust: { cutout } }, look, strength);
        expect(lookStrength(now, look)).toBeCloseTo(strength, 1);
        expect(now.filter?.blur).toBe(3);
        expect(now.adjust.cutout).toEqual(cutout);
        for (const other of LOOKS.slice(1)) {
          if (other !== look) expect(lookStrength(now, other)).toBeNull();
        }
      }
    }
    expect(applyLook({ filter: { contrast: 2 }, adjust: { grain: 5 } }, LOOKS[0]!, 1)).toEqual({
      filter: undefined,
      adjust: {},
    });
  });

  it("holds the shape of a crop frame inside the picture", () => {
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    const square = cropTo(whole, 0.5);
    expect(square).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
    for (const handle of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
      for (const by of [-0.3, -0.05, 0.05, 0.3]) {
        const c = dragRatio({ x: 0.3, y: 0.2, width: 0.3, height: 0.6 }, handle, by, by, 0.5);
        expect(c.width / c.height).toBeCloseTo(0.5, 2);
        expect(Math.min(c.x, c.y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(c.x + c.width, c.y + c.height)).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it("offers masks with few enough points", () => {
    expect(masks().length).toBeGreaterThan(6);
    for (const { clip } of masks()) {
      if (clip?.type === "polygon") expect(clip.points.length).toBeLessThanOrEqual(64);
    }
  });
});

describe("pixels", () => {
  const paint = (colours: number[][]) => Uint8ClampedArray.from(colours.flat());

  it("leaves a picture alone when nothing is set", () => {
    const data = paint([
      [10, 20, 30, 255],
      [200, 100, 50, 128],
    ]);
    const before = [...data];
    adjustPixels(data, 2, 1, {});
    expect([...data]).toEqual(before);
  });

  it("brightens, warms, lifts shadows and never leaves the range", () => {
    const grey = () => paint([[90, 90, 90, 255]]);
    const at = (adjust: object) => {
      const data = grey();
      adjustPixels(data, 1, 1, adjust);
      return [...data];
    };
    expect(at({ exposure: 50 })[0]).toBeGreaterThan(110);
    expect(at({ exposure: -50 })[0]).toBeLessThan(70);
    const [r, , b] = at({ temperature: 60 }) as [number, number, number];
    expect(r).toBeGreaterThan(b + 20);
    expect(at({ shadows: 80 })[0]).toBeGreaterThan(100);
    expect(at({ highlights: -100, shadows: -100, exposure: 100, grain: 100 })[3]).toBe(255);
  });

  it("maps black and white to the two colours of a duotone", () => {
    const data = paint([
      [0, 0, 0, 255],
      [255, 255, 255, 255],
    ]);
    adjustPixels(data, 2, 1, { duotone: { dark: "#102030", light: "#ffcc00", amount: 100 } });
    expect([...data]).toEqual([16, 32, 48, 255, 255, 204, 0, 255]);
  });

  it("removes a background from the edges and keeps the same colour inside", () => {
    // White border, red ring, white centre.
    const size = 5;
    const data = paint(
      Array.from({ length: size * size }, (_, i) => {
        const [x, y] = [i % size, Math.floor(i / size)];
        const ring = Math.max(Math.abs(x - 2), Math.abs(y - 2));
        return ring === 1 ? [220, 0, 0, 255] : [255, 255, 255, 255];
      }),
    );
    const alpha = (d: Uint8ClampedArray, x: number, y: number) => d[(y * size + x) * 4 + 3];
    const cut = { color: "#ffffff", tolerance: 10, soft: 0 };
    const edges = data.slice();
    adjustPixels(edges, size, size, { cutout: { ...cut, edges: true } });
    expect([alpha(edges, 0, 0), alpha(edges, 1, 1), alpha(edges, 2, 2)]).toEqual([0, 255, 255]);
    adjustPixels(data, size, size, { cutout: cut });
    expect([alpha(data, 0, 0), alpha(data, 1, 1), alpha(data, 2, 2)]).toEqual([0, 255, 0]);
  });
});
