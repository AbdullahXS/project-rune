/** Animated GIF: one palette for the whole film, and only what changed in each frame. */
import { Bytes } from "./bytes.ts";
import type { Palette } from "./quantize.ts";

/** Variable-width LZW as GIF writes it, in blocks of up to 255 bytes. */
export function lzw(indexes: Uint8Array, minCode: number): Uint8Array {
  const out = new Bytes();
  const block = new Uint8Array(255);
  let filled = 0;
  let bits = 0;
  let held = 0;
  const byte = (v: number) => {
    block[filled++] = v;
    if (filled === 255) {
      out.u8(255).put(block);
      filled = 0;
    }
  };
  const clear = 1 << minCode;
  const end = clear + 1;
  let width = minCode + 1;
  let next = end + 1;
  const table = new Map<number, number>();
  const write = (code: number) => {
    bits |= code << held;
    held += width;
    while (held >= 8) {
      byte(bits & 255);
      bits >>>= 8;
      held -= 8;
    }
  };
  out.u8(minCode);
  write(clear);
  let prefix = indexes[0] as number;
  for (let i = 1; i < indexes.length; i++) {
    const k = indexes[i] as number;
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    write(prefix);
    // The reader's table is one entry behind: it widens after this code, not before.
    if (next === 1 << width && width < 12) width++;
    if (next === 4096) {
      write(clear);
      table.clear();
      width = minCode + 1;
      next = end + 1;
    } else table.set(key, next++);
    prefix = k;
  }
  write(prefix);
  if (next === 1 << width && width < 12) width++;
  write(end);
  if (held > 0) byte(bits & 255);
  if (filled) out.u8(filled).put(block.subarray(0, filled));
  out.u8(0);
  return out.done();
}

export class GifWriter {
  private readonly out = new Bytes();
  private readonly depth: number;
  private shown: Uint8Array | null = null;
  private pending: { indexes: Uint8Array; delay: number } | null = null;
  private time = 0;
  private written = 0;

  /** `loops` of 0 means for ever. */
  readonly width: number;
  readonly height: number;
  readonly palette: Palette;

  constructor(width: number, height: number, palette: Palette, loops = 0, comment?: string) {
    this.width = width;
    this.height = height;
    this.palette = palette;
    if (width > 65535 || height > 65535) throw new Error("A GIF can be 65 535 pixels a side.");
    this.depth = Math.max(1, Math.ceil(Math.log2(palette.size)));
    const table = new Uint8Array((1 << this.depth) * 3);
    table.set(palette.colours);
    this.out.text("GIF89a").u16(width, true).u16(height, true);
    this.out
      .u8(0x80 | ((this.depth - 1) << 4) | (this.depth - 1))
      .u8(0)
      .u8(0)
      .put(table);
    this.out.u8(0x21).u8(0xff).u8(11).text("NETSCAPE2.0").u8(3).u8(1).u16(loops, true).u8(0);
    if (comment) {
      const text = new TextEncoder().encode(comment).subarray(0, 255);
      this.out.u8(0x21).u8(0xfe).u8(text.length).put(text).u8(0);
    }
  }

  /** One frame of palette indexes and how long it stays, in milliseconds. */
  add(indexes: Uint8Array, delay: number): void {
    if (indexes.length !== this.width * this.height) throw new Error("Wrong frame size.");
    const same = this.pending?.indexes.every((v, i) => v === indexes[i]);
    if (same && this.pending) {
      this.pending.delay += delay;
      return;
    }
    this.flush();
    this.pending = { indexes, delay };
  }

  private flush(): void {
    const frame = this.pending;
    if (!frame) return;
    const { indexes } = frame;
    const see = this.palette.transparent;
    // Delays are whole hundredths; the rest is carried so that the film keeps its length.
    this.time += frame.delay;
    const delay = Math.min(65535, Math.max(2, Math.round(this.time / 10) - this.written));
    this.written += delay;
    // A pixel that turns see-through needs the last picture cleared, so frames stand alone then.
    const clears = see >= 0;
    let x0 = 0;
    let y0 = 0;
    let x1 = this.width;
    let y1 = this.height;
    let pixels = indexes;
    if (!clears && this.shown) {
      x0 = this.width;
      y0 = this.height;
      x1 = 0;
      y1 = 0;
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          const p = y * this.width + x;
          if (indexes[p] !== this.shown[p]) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x + 1);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y + 1);
          }
        }
      }
      if (x1 === 0) x1 = y1 = 1;
      if (x1 === 1 && y1 === 1) x0 = y0 = 0;
      pixels = new Uint8Array((x1 - x0) * (y1 - y0));
      for (let y = y0; y < y1; y++) {
        pixels.set(
          indexes.subarray(y * this.width + x0, y * this.width + x1),
          (y - y0) * (x1 - x0),
        );
      }
    }
    const disposal = clears ? 2 : 1;
    this.out.u8(0x21).u8(0xf9).u8(4);
    this.out
      .u8((disposal << 2) | Number(clears))
      .u16(delay, true)
      .u8(clears ? see : 0)
      .u8(0);
    this.out
      .u8(0x2c)
      .u16(x0, true)
      .u16(y0, true)
      .u16(x1 - x0, true)
      .u16(y1 - y0, true)
      .u8(0);
    this.out.put(lzw(pixels, Math.max(2, this.depth)));
    this.shown = indexes;
  }

  finish(): Uint8Array {
    if (!this.pending) throw new Error("An animation needs at least one frame.");
    this.flush();
    this.pending = null;
    this.out.u8(0x3b);
    return this.out.done();
  }
}
