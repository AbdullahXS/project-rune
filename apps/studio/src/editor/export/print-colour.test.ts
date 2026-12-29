// @vitest-environment jsdom
/**
 * The numbers of colours in a finished PDF, from the drawing of a page to the file. Up to
 * 0.5.0-beta.1 they were handed on as 0 to 255 to a writer that takes 0 to 1.
 */
import { deviceCmyk, FontBook, type Ink, writePrintPdf } from "@rune/print";
import { unzlibSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { vectorise } from "./vector.ts";

const COLOURS = {
  red: "#ff0000",
  grey: "#808080",
  brand: "#1d3557",
  black: "#000000",
  white: "#ffffff",
} as const;

const drawn = (inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${inside}</svg>`;

/** Everything a PDF says in plain words, its streams unpacked. */
function said(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const text = raw.toString("latin1");
  const streams = [...text.matchAll(/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => {
    const from = m.index + m[0].length;
    return Buffer.from(unzlibSync(raw.subarray(from, from + Number(m[1])))).toString("latin1");
  });
  return [text, ...streams].join("\n");
}

async function written(inside: string, ink: Ink | null): Promise<string> {
  const book = new FontBook();
  const { items } = await vectorise(drawn(inside), { book, density: 1, fontCss: "" });
  return said(writePrintPdf([{ width: 100, height: 100, items }], book.programs(), { ink }));
}
const numbers = (text: string, operator: string) =>
  [...text.matchAll(new RegExp(`^((?:-?[\\d.]+ )+)${operator}$`, "gm"))].map((m) =>
    m[1]!.trim().split(" ").map(Number),
  );
const box = (attributes: string) => `<rect x="10" y="10" width="50" height="50" ${attributes}/>`;

// The test browser lacks it; the ids here need no escaping.
beforeAll(() => void vi.stubGlobal("CSS", { escape: (id: string) => id }));
afterAll(() => void vi.unstubAllGlobals());

describe("colours in a PDF", () => {
  const part = (hex: string) =>
    [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

  for (const [name, hex] of Object.entries(COLOURS)) {
    it(`${name} ${hex} is itself, filled and as a line, on screen and in four inks`, async () => {
      const shape = box(`fill="${hex}" stroke="${hex}" stroke-width="2"`);
      const rgb = await written(shape, null);
      for (const operator of ["rg", "RG"]) {
        const [found] = numbers(rgb, operator);
        expect(found).toHaveLength(3);
        found!.forEach((v, i) => {
          expect(v).toBeCloseTo(part(hex)[i]!, 3);
        });
      }
      const inks = new Float64Array(4);
      const [r, g, b] = part(hex).map((v) => v * 255) as [number, number, number];
      deviceCmyk(r, g, b, inks);
      const cmyk = await written(shape, { convert: deviceCmyk, overprintBlack: true });
      for (const operator of ["k", "K"]) {
        const [found] = numbers(cmyk, operator);
        found!.forEach((v, i) => {
          expect(v).toBeCloseTo(inks[i]!, 3);
        });
      }
    });
  }

  it("the ends of a gradient are its colours", async () => {
    const fade = `<defs><linearGradient id="f" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="60" y2="0"><stop offset="0" stop-color="${COLOURS.brand}"/><stop offset="1" stop-color="${COLOURS.grey}"/></linearGradient></defs>${box('fill="url(#f)"')}`;
    const text = await written(fade, null);
    const ends = /\/C0 \[([\d. ]+)\] \/C1 \[([\d. ]+)\]/.exec(text)!;
    [COLOURS.brand, COLOURS.grey].forEach((hex, end) => {
      ends[end + 1]!.split(" ").forEach((v, i) => {
        expect(Number(v)).toBeCloseTo(part(hex)[i]!, 3);
      });
    });
  });

  it("an ink of its own keeps the four numbers it was given", async () => {
    const book = new FontBook();
    const { items } = await vectorise(drawn(box(`fill="${COLOURS.brand}"`)), {
      book,
      density: 1,
      fontCss: "",
      spots: new Map([[0x1d3557, "Harbour Blue"]]),
    });
    const text = said(
      writePrintPdf([{ width: 100, height: 100, items }], book.programs(), {
        ink: { convert: deviceCmyk, overprintBlack: true },
        spots: { "Harbour Blue": { cmyk: [0.95, 0.72, 0.31, 0.24] } },
      }),
    );
    expect(text).toContain("/C1 [0.95 0.72 0.31 0.24]");
    expect(text).toContain("/CSP0 cs 1 scn");
  });
});
