/** Inks of their own: they stay apart from the four, and machine lines never cut into the print. */
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  deviceCmyk,
  type Item,
  type Paint,
  type Rgba,
  rect,
  type ScenePage,
  type Spots,
  writePrintPdf,
} from "../src/index.ts";

/** Every object and drawing of a file as text. */
function read(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const text = raw.toString("latin1");
  const streams = [...text.matchAll(/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => {
    const from = m.index + m[0].length;
    return Buffer.from(unzlibSync(raw.subarray(from, from + Number(m[1])))).toString("latin1");
  });
  return [text.replace(/stream\n[\s\S]*?\nendstream/g, ""), ...streams].join("\n");
}
const ink = { convert: deviceCmyk, overprintBlack: true };
const gold: Rgba = { r: 0.8, g: 0.6, b: 0.2, a: 1, spot: "Gold 7" };
const cut: Rgba = { r: 0.9, g: 0, b: 0.5, a: 1, spot: "CutContour" };
const spots: Spots = {
  "Gold 7": { cmyk: [0.2, 0.4, 0.9, 0.1] },
  CutContour: { overprint: true },
};
const page = (items: Item[]): ScenePage => ({ width: 100, height: 100, items });
const box = (fill: Paint): Item => ({ type: "path", path: rect(10, 10, 50, 50), fill });
const line: Item = {
  type: "path",
  path: rect(5, 5, 90, 90),
  stroke: { colour: cut, width: 1 },
};
const made = (items: Item[], more: object = {}) =>
  read(writePrintPdf([page(items)], new Map(), { ppi: 72, ink, spots, ...more }));

describe("an ink of its own", () => {
  it("is written by its name, with what stands in for it", () => {
    const text = made([box({ type: "solid", colour: gold }), line]);
    expect(text).toMatch(
      /\[\/Separation \/Gold#207 \/DeviceCMYK << [^>]*\/C0 \[0 0 0 0\] \/C1 \[0\.2 0\.4 0\.9 0\.1\] >>\]/,
    );
    // Without numbers of its own the screen colour stands in.
    expect(text).toMatch(/\[\/Separation \/CutContour \/DeviceCMYK/);
    expect(text).toMatch(/\/CSP0 cs 1 scn\n10 10 m/);
    expect(text).toMatch(/\/CSP1 CS 1 SCN/);
    expect(text).not.toMatch(/ [kK]\n/);
  });

  it("overprints only where it has to", () => {
    const text = made([box({ type: "solid", colour: gold }), line]);
    const drawing = text.slice(text.indexOf("/CSP0 cs"));
    const state = /\/(G\d) gs\n\/CSP1 CS/.exec(drawing)?.[1];
    expect(state).toBeTruthy();
    expect(text).toContain("<< /Type /ExtGState /OP true /op true /OPM 1 >>");
    expect(text.slice(0, text.indexOf("/CSP0 cs 1 scn"))).not.toMatch(/gs\n$/);
  });

  it("stays one ink in a tint and in a gradient of itself, and mixes as four", () => {
    const fade = (to: Rgba): Paint => ({
      type: "linear",
      from: [10, 0],
      to: [60, 0],
      stops: [
        { at: 0, colour: gold },
        { at: 1, colour: to },
      ],
    });
    expect(made([box({ type: "solid", colour: { ...gold, a: 0.4 } })])).toMatch(
      /\/ca 0\.4[\s\S]*\/CSP0 cs 1 scn/,
    );
    expect(made([box(fade({ ...gold, a: 0 }))])).toMatch(
      /\/ShadingType 2 \/ColorSpace \d+ 0 R [\s\S]*\/C0 \[1\] \/C1 \[1\]/,
    );
    expect(made([box(fade({ r: 1, g: 1, b: 1, a: 1 }))])).toMatch(
      /\/ShadingType 2 \/ColorSpace \/DeviceCMYK/,
    );
  });

  it("is kept in a file with screen colours, and dropped where nobody asked for it", () => {
    expect(made([box({ type: "solid", colour: gold })], { ink: null })).toMatch(
      /\/Separation \/Gold#207 \/DeviceRGB << [^>]*\/C0 \[1 1 1\] \/C1 \[0\.8 0\.6 0\.2\]/,
    );
    expect(made([box({ type: "solid", colour: gold }), line], { spots: {} })).not.toContain(
      "/Separation /Gold",
    );
  });
});

describe("copies put on a sheet by hand", () => {
  it("are turned about their own corner and cut to an outline", () => {
    const bytes = writePrintPdf([page([box({ type: "solid", colour: gold })])], new Map(), {
      ppi: 72,
      layout: {
        type: "placed",
        sheet: { width: 400, height: 300 },
        copies: [
          { x: 20, y: 30, turn: 0 },
          { x: 250, y: 30, turn: 90 },
        ],
        clip: rect(0, 0, 80, 80),
      },
    });
    const text = read(bytes);
    expect(text).toContain("/MediaBox [0 0 400 300]");
    expect(text).toContain("1 0 0 -1 20 270 cm");
    // Turned to the right: across becomes down, and down becomes left.
    expect(text).toContain("0 -1 -1 0 250 270 cm");
    expect(text.match(/\/X0 Do/g)).toHaveLength(2);
  });
});
