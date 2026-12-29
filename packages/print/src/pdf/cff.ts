/** A CFF font holding only the glyphs a file uses, built from their outlines. */
import { Bytes } from "../bytes.ts";
import type { PathOp } from "./scene.ts";

export interface CffGlyph {
  advance: number;
  path: PathOp[];
}

const number = (out: Bytes, v: number) => {
  const n = Math.max(-32768, Math.min(32767, Math.round(v)));
  out.u8(28).u16(n & 0xffff);
};

function charString({ advance, path }: CffGlyph): Uint8Array {
  const out = new Bytes();
  number(out, advance);
  let x = 0;
  let y = 0;
  let open: [number, number] = [0, 0];
  const delta = (toX: number, toY: number) => {
    const dx = Math.round(toX) - x;
    const dy = Math.round(toY) - y;
    number(out, dx);
    number(out, dy);
    x += dx;
    y += dy;
  };
  for (const op of path) {
    if (op[0] === "M") {
      delta(op[1], op[2]);
      out.u8(21);
      open = [op[1], op[2]];
    } else if (op[0] === "L") {
      delta(op[1], op[2]);
      out.u8(5);
    } else if (op[0] === "C") {
      delta(op[1], op[2]);
      delta(op[3], op[4]);
      delta(op[5], op[6]);
      out.u8(8);
    } else if (x !== Math.round(open[0]) || y !== Math.round(open[1])) {
      // Outlines close by themselves; the line back is drawn for readers that expect it.
      delta(open[0], open[1]);
      out.u8(5);
    }
  }
  out.u8(14);
  return out.done();
}

function index(items: readonly Uint8Array[]): Uint8Array {
  const out = new Bytes().u16(items.length);
  if (!items.length) return out.done();
  out.u8(4);
  let at = 1;
  out.u32(at);
  for (const item of items) {
    at += item.length;
    out.u32(at);
  }
  for (const item of items) out.put(item);
  return out.done();
}

const dictInt = (out: Bytes, v: number) => out.u8(29).u32(v >>> 0);
const dictReal = (out: Bytes, v: number) => {
  const text = `${v.toFixed(10).replace(/0+$/, "").replace(/\.$/, "")}f`;
  const nibbles = [...text].map((c) => (c === "." ? 10 : c === "-" ? 14 : c === "f" ? 15 : +c));
  if (nibbles.length % 2) nibbles.push(15);
  out.u8(30);
  for (let i = 0; i < nibbles.length; i += 2) out.u8((nibbles[i]! << 4) | nibbles[i + 1]!);
};

/**
 * `glyphs[0]` is .notdef; the place of a glyph in the list is its number in the file. The font is
 * keyed by those numbers (CID), as every other writer does it: Windows shows Arial instead of a
 * font that is keyed by names here, although a PDF may hold one.
 */
export function writeCff(
  name: string,
  unitsPerEm: number,
  glyphs: readonly CffGlyph[],
): Uint8Array {
  const text = new TextEncoder();
  const header = new Uint8Array([1, 0, 4, 4]);
  const names = index([text.encode(name)]);
  const strings = index([text.encode("Adobe"), text.encode("Identity")]);
  const subrs = index([]);
  const last = glyphs.length - 1;
  const charset =
    last > 0
      ? new Bytes()
          .u8(2)
          .u16(1)
          .u16(last - 1)
      : new Bytes().u8(0);
  // One set of private values holds for all glyphs.
  const select = new Bytes().u8(3).u16(1).u16(0).u8(0).u16(glyphs.length);
  const chars = index(glyphs.map(charString));
  const xs: number[] = [0];
  const ys: number[] = [0];
  for (const g of glyphs) {
    for (const op of g.path) {
      for (let i = 1; i < op.length; i += 2) {
        xs.push(op[i] as number);
        ys.push(op[i + 1] as number);
      }
    }
  }
  const box = [Math.min, Math.min, Math.max, Math.max].map((pick, i) =>
    (i % 2 ? ys : xs).reduce((a, b) => pick(a, b)),
  );
  const top = (at: { charset: number; select: number; chars: number; fonts: number }) => {
    const out = new Bytes();
    // Registry, ordering and supplement come first.
    for (const v of [391, 392, 0]) dictInt(out, v);
    out.u8(12).u8(30);
    for (const v of [1 / unitsPerEm, 0, 0, 1 / unitsPerEm, 0, 0]) dictReal(out, v);
    out.u8(12).u8(7);
    for (const v of box) dictInt(out, Math.round(v));
    out.u8(5);
    dictInt(out, glyphs.length);
    out.u8(12).u8(34);
    dictInt(out, at.charset);
    out.u8(15);
    dictInt(out, at.select);
    out.u8(12).u8(37);
    dictInt(out, at.chars);
    out.u8(17);
    dictInt(out, at.fonts);
    out.u8(12).u8(36);
    return index([out.done()]);
  };
  // defaultWidthX and nominalWidthX are both zero: every glyph states its whole width.
  const privateDict = new Uint8Array([139, 20, 139, 21]);
  const fonts = (privateAt: number) => {
    const out = new Bytes();
    dictInt(out, privateDict.length);
    dictInt(out, privateAt);
    out.u8(18);
    return index([out.done()]);
  };
  // Offsets are written at a fixed width, so the size of these parts does not depend on them.
  const none = { charset: 0, select: 0, chars: 0, fonts: 0 };
  const at = { ...none };
  at.charset = header.length + names.length + top(none).length + strings.length + subrs.length;
  const charsetBytes = charset.done();
  const selectBytes = select.done();
  at.select = at.charset + charsetBytes.length;
  at.chars = at.select + selectBytes.length;
  at.fonts = at.chars + chars.length;
  return new Bytes()
    .put(header)
    .put(names)
    .put(top(at))
    .put(strings)
    .put(subrs)
    .put(charsetBytes)
    .put(selectBytes)
    .put(chars)
    .put(fonts(at.fonts + fonts(0).length))
    .put(privateDict)
    .done();
}
