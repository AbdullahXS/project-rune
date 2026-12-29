/** Printer profiles of version 4, which only ever change by reading more than they used to. */
import { describe, expect, it } from "vitest";
import { parseIcc, printedWith } from "../src/index.ts";

const ascii = (s: string) => [...Buffer.from(s, "latin1")];
const u32 = (...v: number[]) =>
  v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const u16 = (...v: number[]) => v.flatMap((n) => [(n >> 8) & 255, n & 255]);
const fixed = (...v: number[]) => u32(...v.map((n) => Math.round(n * 65536)));

/** Straight curves in the two ways a file can write them. */
const curves = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    i % 2
      ? [...ascii("curv"), ...u32(0, 0)]
      : [...ascii("para"), ...u32(0), ...u16(0, 0), ...fixed(1)],
  ).flat();

function table(kind: "mAB " | "mBA ", inputs: number, outputs: number, cells: number[]) {
  const lab = curves(3);
  const inks = curves(4);
  const grid = [...Array(16)].map((_, i) => (i < inputs ? 2 : 0));
  const clut = [...grid, 2, 0, 0, 0, ...u16(...cells)];
  const matrix = fixed(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0);
  const at = [32, 32 + lab.length, 0, 0, 0];
  at[2] = at[1]! + matrix.length;
  at[3] = at[2]! + lab.length;
  at[4] = at[3]! + clut.length;
  return [
    ...ascii(kind),
    ...u32(0),
    inputs,
    outputs,
    0,
    0,
    ...u32(...at),
    ...lab,
    ...matrix,
    ...lab,
    ...clut,
    ...inks,
  ];
}

/** A press that prints lightness with black ink only, on yellowish paper. */
function profile(change: (tags: Record<string, number[]>) => void = () => {}) {
  const name = [...Buffer.from("Prüfpapier", "utf16le")];
  for (let i = 0; i < name.length; i += 2) name.splice(i, 2, name[i + 1]!, name[i]!);
  const grey = Math.round((128 / 255) * 65535);
  const tags: Record<string, number[]> = {
    B2A1: table(
      "mBA ",
      3,
      4,
      [0, 1].flatMap((l) => [0, 1, 2, 3].flatMap(() => [0, 0, 0, l ? 0 : 65535])),
    ),
    A2B1: table(
      "mAB ",
      4,
      3,
      Array.from({ length: 16 }, (_, i) => [i & 1 ? 0 : 65535, grey, grey]).flat(),
    ),
    desc: [...ascii("mluc"), ...u32(0, 1, 12), ...ascii("deDE"), ...u32(name.length, 28), ...name],
    wtpt: [...ascii("XYZ "), ...u32(0), ...fixed(0.85, 0.88, 0.65)],
  };
  change(tags);
  const entries = Object.entries(tags);
  let at = 132 + entries.length * 12;
  const head = [...Array(128).fill(0)];
  head.splice(8, 1, 4);
  head.splice(16, 8, ...ascii("CMYKLab "));
  head.splice(36, 4, ...ascii("acsp"));
  const list: number[] = [];
  const body: number[] = [];
  for (const [tag, bytes] of entries) {
    list.push(...ascii(tag), ...u32(at, bytes.length));
    body.push(...bytes);
    at += bytes.length;
  }
  return new Uint8Array([...head, ...u32(entries.length), ...list, ...body]);
}

describe("a version 4 printer profile", () => {
  it("gives its name, its inks and what they look like", () => {
    const icc = parseIcc(profile());
    expect([icc.name, icc.version]).toEqual(["Prüfpapier", 4]);
    const inks = new Float64Array(4);
    icc.convert(0, 0, 0, inks);
    expect([...inks].map((v) => Number(v.toFixed(3)))).toEqual([0, 0, 0, 1]);
    icc.convert(119, 119, 119, inks);
    expect(inks[3]).toBeCloseTo(0.5, 2);
    const [L, a, b] = icc.look!(inks);
    expect(L).toBeCloseTo(50, 0);
    expect(Math.hypot(a, b)).toBeLessThan(0.01);
  });

  it("says what a colour becomes, and how far that is from it", () => {
    const icc = parseIcc(profile());
    const print = printedWith(icc, { limit: 300, asPaper: false })!;
    const grey = print(119, 119, 119);
    expect(grey.away).toBeLessThan(1);
    for (const v of grey.rgb) expect(Math.abs(v - 119)).toBeLessThan(2);
    // This press has no red.
    const red = print(255, 0, 0);
    expect(red.away).toBeGreaterThan(80);
    expect(Math.max(...red.rgb) - Math.min(...red.rgb)).toBeLessThan(2);
    const [r, , blue] = printedWith(icc, { limit: 300, asPaper: true })!(255, 255, 255).rgb;
    expect(r - blue).toBeGreaterThan(15);
  });

  it("without the way back it still prints, but shows nothing", () => {
    const icc = parseIcc(profile((tags) => delete tags.A2B1));
    expect(icc.look).toBeNull();
    expect(printedWith(icc, { limit: 300, asPaper: false })).toBeNull();
  });

  it("refuses tables that point outside themselves or are cut off", () => {
    const wrong = (change: (table: number[]) => void) => () =>
      parseIcc(profile((tags) => change(tags.B2A1!)));
    expect(wrong((t) => t.splice(24, 4, ...u32(0x7fffffff)))).toThrow("cut off");
    expect(wrong((t) => t.splice(12, 4, ...u32(9)))).toThrow("cannot be used");
    expect(wrong((t) => t.splice(200))).toThrow("cut off");
    expect(wrong((t) => t.splice(24, 4, ...u32(0)))).toThrow("wrong shape");
    expect(wrong((t) => t.splice(0, 4, ...ascii("abcd")))).toThrow("unknown kind");
  });
});
