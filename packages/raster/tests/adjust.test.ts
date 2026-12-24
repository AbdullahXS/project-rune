import { describe, expect, it } from "vitest";
import {
  type Adjust,
  AdjustSchema,
  type AdjustType,
  adjuster,
  neutral,
  parseCube,
} from "../src/adjust.ts";

const run = (a: Adjust, ...rgb: number[]) => {
  const px = Float32Array.from([...rgb.map((v) => v / 255), 1]);
  adjuster(AdjustSchema.parse(a) as Adjust)(px);
  return [...px].slice(0, 3).map((v) => Math.round(v * 255));
};
const COLOURS = [
  [0, 0, 0],
  [255, 255, 255],
  [128, 128, 128],
  [200, 30, 60],
  [20, 140, 90],
  [240, 220, 40],
];
const still: AdjustType[] = [
  "levels",
  "curves",
  "brightness",
  "exposure",
  "balance",
  "hue",
  "vibrance",
  "colour-balance",
  "mixer",
  "selective",
];

describe("adjustments", () => {
  it.each(still)("%s changes nothing while neutral", (type) => {
    for (const c of COLOURS) {
      for (const [i, v] of run(neutral(type as "levels"), ...c).entries()) {
        expect(Math.abs(v - (c[i] as number))).toBeLessThanOrEqual(1);
      }
    }
  });

  it("levels: black, white, gamma and output", () => {
    const l = neutral("levels") as Extract<Adjust, { type: "levels" }>;
    const rgb = { inBlack: 0.2, inWhite: 0.8, gamma: 1, outBlack: 0, outWhite: 1 };
    expect(run({ ...l, rgb }, 51, 128, 204)).toEqual([0, 128, 255]);
    expect(run({ ...l, rgb: { ...l.rgb, gamma: 2 } }, 64, 64, 64)[0]).toBe(128);
    expect(run({ ...l, red: { ...l.red, outWhite: 0.5 } }, 200, 200, 200)).toEqual([100, 200, 200]);
  });

  it("curves pass through their points, per channel", () => {
    const c = neutral("curves") as Extract<Adjust, { type: "curves" }>;
    const bent: [number, number][] = [
      [0, 0],
      [0.5, 0.75],
      [1, 1],
    ];
    expect(run({ ...c, rgb: bent }, 127.5, 0, 255)).toEqual([191, 0, 255]);
    expect(run({ ...c, green: bent }, 127.5, 127.5, 127.5)).toEqual([128, 191, 128]);
  });

  it("exposure works on light: one stop doubles it", () => {
    const e = { type: "exposure", exposure: 1, offset: 0, gamma: 1 } as const;
    // 0.2140 linear is 0.5 displayed; twice as much light is 0.6858.
    expect(run(e, 127.5, 127.5, 127.5)[0]).toBe(175);
    expect(run({ ...e, exposure: -1 }, 127.5, 127.5, 127.5)[0]).toBe(92);
  });

  it("white balance warms without changing brightness much", () => {
    const [r, g, b] = run({ type: "balance", temperature: 0.5, tint: 0 }, 128, 128, 128) as [
      number,
      number,
      number,
    ];
    expect(r).toBeGreaterThan(128);
    expect(b).toBeLessThan(128);
    expect(Math.abs(0.2126 * r + 0.7152 * g + 0.0722 * b - 128)).toBeLessThan(4);
  });

  it("hue: turns everything, or only one range", () => {
    const h = neutral("hue") as Extract<Adjust, { type: "hue" }>;
    expect(run({ ...h, master: { h: 120, s: 0, l: 0 } }, 255, 0, 0)).toEqual([0, 255, 0]);
    const reds = { ...h, reds: { h: 0, s: -1, l: 0 } };
    expect(run(reds, 255, 0, 0)).toEqual([128, 128, 128]);
    expect(run(reds, 0, 0, 255)).toEqual([0, 0, 255]);
    expect(run(reds, 0, 255, 255)).toEqual([0, 255, 255]);
    expect(run({ ...h, colorize: true, master: { h: -120, s: 1, l: 0 } }, 128, 128, 128)).toEqual([
      1, 1, 255,
    ]);
  });

  it("vibrance moves dull colours more than strong ones", () => {
    const v = { type: "vibrance", vibrance: 1, saturation: 0 } as const;
    const gain = (c: number[]) => {
      const out = run(v, ...c);
      return (Math.max(...out) - Math.min(...out)) / (Math.max(...c) - Math.min(...c));
    };
    expect(gain([110, 120, 140])).toBeGreaterThan(gain([40, 90, 200]));
    expect(run({ ...v, vibrance: 0, saturation: -1 }, 255, 0, 0)).toEqual([54, 54, 54]);
  });

  it("colour balance pushes the range asked for", () => {
    const c = neutral("colour-balance") as Extract<Adjust, { type: "colour-balance" }>;
    const low = { ...c, shadows: [1, 0, 0] as [number, number, number], keepLight: false };
    expect(run(low, 40, 40, 40)[0]).toBeGreaterThan(100);
    expect(run(low, 230, 230, 230)).toEqual([230, 230, 230]);
  });

  it("black and white weighs colours", () => {
    const m = { ...(neutral("mono") as Extract<Adjust, { type: "mono" }>) };
    expect(run({ ...m, reds: 1 }, 255, 0, 0)).toEqual([255, 255, 255]);
    expect(run({ ...m, reds: 0 }, 255, 0, 0)).toEqual([0, 0, 0]);
    expect(run(m, 90, 90, 90)).toEqual([90, 90, 90]);
  });

  it("gradient map, channel mixer, posterise, threshold, invert", () => {
    expect(
      run(
        {
          type: "gradient-map",
          stops: [
            { at: 0, color: "#ff0000" },
            { at: 1, color: "#0000ff" },
          ],
          reverse: false,
        },
        255,
        255,
        255,
      ),
    ).toEqual([0, 0, 255]);
    const mixer = neutral("mixer") as Extract<Adjust, { type: "mixer" }>;
    expect(run({ ...mixer, red: [0, 1, 0, 0] }, 10, 200, 30)).toEqual([200, 200, 30]);
    expect(run({ ...mixer, red: [0, 0, 1, 0], mono: true }, 10, 200, 30)).toEqual([30, 30, 30]);
    expect(run({ type: "posterise", levels: 2 }, 100, 200, 127)).toEqual([0, 255, 0]);
    expect(run({ type: "threshold", level: 0.5 }, 200, 200, 200)).toEqual([255, 255, 255]);
    expect(run({ type: "threshold", level: 0.5 }, 0, 0, 255)).toEqual([0, 0, 0]);
    expect(run({ type: "invert" }, 10, 200, 30)).toEqual([245, 55, 225]);
  });

  it("selective colour adds ink to its range only", () => {
    const s = neutral("selective") as Extract<Adjust, { type: "selective" }>;
    const reds = { ...s, reds: [1, 0, 0, 0] as [number, number, number, number], absolute: true };
    expect(run(reds, 255, 0, 0)).toEqual([0, 0, 0]);
    expect(run(reds, 0, 0, 255)).toEqual([0, 0, 255]);
    const whites = {
      ...s,
      whites: [0, 0, 1, 0] as [number, number, number, number],
      absolute: true,
    };
    expect(run(whites, 255, 255, 255)).toEqual([255, 255, 0]);
  });

  it("reads .cube tables and refuses broken ones", () => {
    const rows: string[] = [];
    for (let b = 0; b < 2; b++)
      for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push(`${b} ${g} ${r}`);
    const swap = parseCube(`TITLE "Swap"\n# note\nLUT_3D_SIZE 2\n${rows.join("\n")}`, "x");
    if ("error" in swap) throw new Error(swap.error);
    expect(swap.name).toBe("Swap");
    expect(run(swap, 255, 100, 20)).toEqual([20, 100, 255]);
    expect(run({ ...swap, amount: 0.5 }, 200, 100, 0)).toEqual([100, 100, 100]);
    const line = parseCube("LUT_1D_SIZE 2\n1 1 1\n0 0 0", "Negative");
    if ("error" in line) throw new Error(line.error);
    expect(run(line, 255, 100, 0)).toEqual([0, 155, 255]);
    expect(parseCube("LUT_3D_SIZE 3\n0 0 0", "x")).toHaveProperty("error");
    expect(parseCube("LUT_3D_SIZE 2\n0 0 zero", "x")).toHaveProperty("error");
    expect(parseCube("hello", "x")).toHaveProperty("error");
  });
});
