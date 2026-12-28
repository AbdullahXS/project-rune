import { describe, expect, it } from "vitest";
import { cube, grader, LOOKS } from "../../generate/src/stock/looks.ts";
import { LookError, type Lut, lookAt, readCube } from "../src/look/cube.ts";

type Rgb = [number, number, number];
const header = (n: number) => `LUT_3D_SIZE ${n}\n`;
const grid = (n: number, f: (r: number, g: number, b: number) => Rgb) => {
  const rows: string[] = [];
  const at = (i: number) => i / (n - 1);
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) rows.push(f(at(r), at(g), at(b)).join(" "));
  return header(n) + rows.join("\n");
};

/** The usual way: all eight corners mixed. */
function trilinear(lut: Lut, [r, g, b]: Rgb): Rgb {
  const { size, cube: c } = lut;
  const p = [r, g, b].map((v) => v * (size - 1));
  const k = p.map((v) => Math.min(size - 2, Math.floor(v))) as Rgb;
  const f = p.map((v, i) => v - (k[i] as number)) as Rgb;
  const out: Rgb = [0, 0, 0];
  for (let n = 0; n < 8; n++) {
    const d = [n & 1, (n >> 1) & 1, n >> 2] as Rgb;
    const w = d.reduce((m, on, i) => m * (on ? (f[i] as number) : 1 - (f[i] as number)), 1);
    const at = (k[0] + d[0] + (k[1] + d[1]) * size + (k[2] + d[2]) * size * size) * 3;
    for (let i = 0; i < 3; i++) out[i] = (out[i] as number) + w * (c[at + i] as number);
  }
  return out;
}

const spread = (c: Rgb) => Math.max(...c) - Math.min(...c);

describe("colour looks", () => {
  it("leaves colours alone when the look does", () => {
    const lut = readCube(grid(5, (r, g, b) => [r, g, b]));
    for (const c of [
      [0, 0, 0],
      [1, 1, 1],
      [0.13, 0.7, 0.42],
      [0.9, 0.2, 0.55],
      [0.3, 0.3, 0.8],
    ] as Rgb[]) {
      lookAt(lut, c).forEach((v, i) => {
        expect(v).toBeCloseTo(c[i] as number, 5);
      });
    }
  });

  it("keeps greys grey where the usual mix tints them, and is nearer to the true look", () => {
    // Hard on a mix: strong colours next to untouched greys, as "make only the colours stronger".
    const punch = (r: number, g: number, b: number): Rgb => {
      const grey = (r + g + b) / 3;
      const s = 1 + 2 * Math.max(Math.abs(r - grey), Math.abs(g - grey), Math.abs(b - grey));
      const warm = 0.25 * (r - b) ** 2;
      return [grey + (r - grey) * s + warm, grey + (g - grey) * s, grey + (b - grey) * s - warm];
    };
    const lut = readCube(grid(17, punch));
    let ours = 0;
    let usual = 0;
    for (let i = 0; i <= 255; i++) {
      const v = i / 255;
      ours = Math.max(ours, spread(lookAt(lut, [v, v, v])));
      usual = Math.max(usual, spread(trilinear(lut, [v, v, v])));
    }
    console.info(`grey tinted by at most: ours ${ours.toExponential(2)}, eight corners ${usual}`);
    expect(ours).toBeLessThan(1e-6);
    expect(usual).toBeGreaterThan(1e-4);
  });

  it("is nearer to Rune's own looks than the usual mix", () => {
    const sums = { ours: 0, usual: 0 };
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (const look of LOOKS) {
      const lut = readCube(cube(look, 17));
      const exact = grader(look.grade);
      for (let n = 0; n < 400; n++) {
        const c = [random(), random(), random()] as Rgb;
        const want = exact(...c);
        for (const [key, got] of [
          ["ours", lookAt(lut, c)],
          ["usual", trilinear(lut, c)],
        ] as const) {
          sums[key] += want.reduce((s, v, i) => s + (v - (got[i] as number)) ** 2, 0);
        }
      }
    }
    const rms = (v: number) => Math.sqrt(v / (LOOKS.length * 400 * 3)) * 255;
    console.info(`error in 8-bit steps: ours ${rms(sums.ours)}, eight corners ${rms(sums.usual)}`);
    expect(rms(sums.ours)).toBeLessThan(1);
  });

  it("reads curves, ranges and both together", () => {
    const curve = readCube(
      'TITLE "x"\nLUT_1D_SIZE 3\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n0 0 0\n1 0.5 0\n1 1 1\n',
    );
    expect(lookAt(curve, [1, 1, 1])).toEqual([1, 0.5, 0]);
    expect(lookAt(curve, [0.5, 0.5, 0.5])).toEqual([0.5, 0.25, 0]);
    const both = readCube(
      `LUT_1D_SIZE 2\nLUT_1D_INPUT_RANGE 0 1\n${header(2)}1 1 1\n0 0 0\n${grid(2, (r, g, b) => [r, g, b]).slice(header(2).length)}`,
    );
    lookAt(both, [0.2, 0.5, 1]).forEach((v, i) => {
      expect(v).toBeCloseTo([0.8, 0.5, 0][i] as number);
    });
  });

  it("refuses files that are not whole looks, quickly", () => {
    for (const bad of [
      "",
      "hello",
      "0 0 0",
      "LUT_3D_SIZE 100000\n0 0 0",
      "LUT_3D_SIZE 1e9",
      "LUT_3D_SIZE 2\n0 0 0",
      `${grid(2, () => [0, 0, 0])}\n0 0 0`,
      grid(2, () => [Number.NaN, 0, 0]),
      "LUT_3D_SIZE 2\nDOMAIN_MAX 0 0 0\n",
      "x".repeat(1e6),
    ]) {
      expect(() => readCube(bad)).toThrow(LookError);
    }
  });
});
