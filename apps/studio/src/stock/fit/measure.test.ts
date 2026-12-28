import { describe, expect, it } from "vitest";
import {
  contrast,
  cover,
  type Fit,
  type FrameSpec,
  fitOf,
  luminance,
  oklab,
  order,
  type Pixels,
  type Rgb,
  reason,
} from "./measure.ts";

/** A picture painted by a rule. */
function paint(width: number, height: number, colour: (x: number, y: number) => Rgb): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([...colour(x / width, y / height), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const checks = (x: number, y: number): Rgb =>
  (Math.floor(x * 32) + Math.floor(y * 32)) % 2 ? [255, 255, 255] : [150, 150, 150];

/** White text at the left of a wide frame. */
const frame: FrameSpec = {
  width: 400,
  height: 200,
  at: { x: 0.5, y: 0.5 },
  texts: [{ box: { x: 0.05, y: 0.3, width: 0.35, height: 0.4 }, colour: [255, 255, 255], need: 3 }],
  colours: [
    [20, 40, 90],
    [255, 255, 255],
  ],
};
const size = { width: 400, height: 200 };
const calmLeft = paint(128, 64, (x, y) => (x < 0.5 ? [20, 30, 60] : checks(x, y)));
const busyLeft = paint(128, 64, (x, y) => (x < 0.5 ? checks(x, y) : [20, 30, 60]));

describe("crop", () => {
  it("cuts the longer side, held where the frame holds it", () => {
    expect(cover({ width: 200, height: 100 }, { width: 100, height: 100 })).toEqual({
      x: 0.25,
      y: 0,
      width: 0.5,
      height: 1,
    });
    expect(cover({ width: 100, height: 200 }, { width: 100, height: 100 }, { x: 0, y: 0 }).y).toBe(
      0,
    );
    expect(fitOf(frame, { width: 100, height: 100 }, null).lost).toBeCloseTo(0.5);
  });
});

describe("colour", () => {
  it("knows black from white", () => {
    expect(oklab([0, 0, 0])[0]).toBeCloseTo(0);
    expect(oklab([255, 255, 255])[0]).toBeCloseTo(1, 3);
    expect(contrast(luminance([0, 0, 0]), luminance([255, 255, 255]))).toBeCloseTo(21);
  });
});

describe("best fit", () => {
  it("puts a dark, calm left before a bright, busy one behind white text", () => {
    const fits = new Map([
      ["busy", fitOf(frame, size, busyLeft)],
      ["calm", fitOf(frame, size, calmLeft)],
    ]);
    expect(order(["busy", "calm"], (k) => fits.get(k))).toEqual(["calm", "busy"]);
    expect(fits.get("calm")).toMatchObject({ readable: true, lost: 0 });
    expect(fits.get("busy")?.readable).toBe(false);
    expect(reason(fits.get("calm"))).toBe("No cropping · Text readable");
    expect(reason(fits.get("busy"))).toBe("Text hard to read");
  });

  it("never lets unreadable text come first, however well it fits otherwise", () => {
    const poor: Fit = { lost: 0.8, busy: 1, readable: true, shortfall: 0, colour: 1 };
    const unreadable: Fit = { lost: 0, busy: 0, readable: false, shortfall: 0.01, colour: 0 };
    const fits = [unreadable, poor];
    expect(order([0, 1], (i) => fits[i])[0]).toBe(1);
  });

  it("orders a picture that cannot be read by its shape alone and does not mark it", () => {
    const whole = fitOf(frame, size, null);
    const cut = fitOf(frame, { width: 100, height: 300 }, null);
    const fits: (Fit | undefined)[] = [cut, whole];
    expect(order([0, 1], (i) => fits[i])).toEqual([1, 0]);
    expect(reason(whole)).toBe("");
  });

  it("finds text that meets its own brightness somewhere behind it unreadable", () => {
    // Each end of the ramp contrasts enough; the middle is the colour of the text.
    const ramp = paint(128, 64, (_, y) => [y * 255, y * 255, y * 255]);
    const grey: FrameSpec = { ...frame, texts: [{ ...frame.texts[0]!, colour: [128, 128, 128] }] };
    grey.texts[0]!.box = { x: 0, y: 0, width: 0.5, height: 1 };
    expect(fitOf(grey, size, ramp).readable).toBe(false);
  });

  it("leaves readability out without text", () => {
    const fit = fitOf({ ...frame, texts: [] }, size, calmLeft);
    expect(fit.readable).toBeUndefined();
    expect(fit.colour).toBeDefined();
  });
});
