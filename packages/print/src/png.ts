/** PNG and animated PNG. */
import { zlibSync } from "fflate";
import { ascii, Bytes, checkRaster, concat, hasTransparency, type Raster } from "./bytes.ts";
import { type Dither, Histogram, indexPixels } from "./quantize.ts";

export interface PngOptions {
  /** `full` keeps every colour; `palette` is at most 256 of them; `grey` drops colour. */
  colour?: "full" | "palette" | "grey";
  dither?: Dither;
  /** Drawn in seven passes, so that a slow download shows the whole picture early. */
  interlace?: boolean;
  dpi?: number | undefined;
  /** An RGB colour profile for numbers that are not sRGB. */
  icc?: Uint8Array | undefined;
  /** Text stored in the file, such as Title and Software. */
  text?: Record<string, string> | undefined;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC[(c ^ byte) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(ascii(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Rows of `bpp`-byte pixels, each behind its filter byte: Paeth, or none for palette indexes. */
function filtered(pixels: Uint8Array, width: number, height: number, bpp: number): Uint8Array {
  const stride = width * bpp;
  const out = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    if (bpp === 1) {
      out.set(pixels.subarray(y * stride, (y + 1) * stride), row + 1);
      continue;
    }
    out[row] = 4;
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= bpp ? (pixels[i - bpp] as number) : 0;
      const b = y > 0 ? (pixels[i - stride] as number) : 0;
      const c = x >= bpp && y > 0 ? (pixels[i - stride - bpp] as number) : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      out[row + 1 + x] = (pixels[i] as number) - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
  }
  return out;
}

const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

function packed(
  pixels: Uint8Array,
  width: number,
  height: number,
  bpp: number,
  interlace: boolean,
): Uint8Array {
  if (!interlace) return zlibSync(filtered(pixels, width, height, bpp), { level: 6 });
  const parts = PASSES.flatMap(([x0, y0, dx, dy]) => {
    const w = Math.ceil((width - x0) / dx);
    const h = Math.ceil((height - y0) / dy);
    if (w <= 0 || h <= 0) return [];
    const pass = new Uint8Array(w * h * bpp);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const from = ((y0 + y * dy) * width + x0 + x * dx) * bpp;
        pass.set(pixels.subarray(from, from + bpp), (y * w + x) * bpp);
      }
    }
    return [filtered(pass, w, h, bpp)];
  });
  return zlibSync(concat(parts), { level: 6 });
}

function header(width: number, height: number, type: number, interlace: boolean): Uint8Array {
  return chunk(
    "IHDR",
    new Bytes().u32(width).u32(height).u8(8).u8(type).u8(0).u8(0).u8(Number(interlace)).done(),
  );
}

function extras(options: PngOptions): Uint8Array[] {
  // A grey picture may not carry an RGB profile.
  const out = [
    options.icc && options.colour !== "grey"
      ? chunk("iCCP", concat([ascii("ICC"), new Uint8Array(2), zlibSync(options.icc)]))
      : chunk("sRGB", new Uint8Array([0])),
  ];
  if (options.dpi) {
    const perMetre = Math.round(options.dpi / 0.0254);
    out.push(chunk("pHYs", new Bytes().u32(perMetre).u32(perMetre).u8(1).done()));
  }
  return out;
}

const textChunks = (text: Record<string, string> = {}) =>
  Object.entries(text).map(([key, value]) =>
    // International text: keyword, no compression, no language, UTF-8.
    chunk(
      "iTXt",
      concat([ascii(key.slice(0, 79)), new Uint8Array(5), new TextEncoder().encode(value)]),
    ),
  );

export function writePng(raster: Raster, options: PngOptions = {}): Uint8Array {
  checkRaster(raster);
  const { width, height, data } = raster;
  const { colour = "full", interlace = false } = options;
  const before: Uint8Array[] = [];
  let type: number;
  let pixels: Uint8Array;
  let bpp: number;
  if (colour === "palette") {
    const histogram = new Histogram();
    histogram.add(raster);
    const palette = histogram.palette();
    pixels = indexPixels(raster, palette, options.dither ?? "diffusion");
    type = 3;
    bpp = 1;
    before.push(chunk("PLTE", palette.colours));
    if (palette.transparent >= 0) {
      const alpha = new Uint8Array(palette.transparent + 1).fill(255);
      alpha[palette.transparent] = 0;
      before.push(chunk("tRNS", alpha));
    }
  } else {
    const alpha = hasTransparency(raster);
    const grey = colour === "grey";
    bpp = (grey ? 1 : 3) + Number(alpha);
    type = grey ? (alpha ? 4 : 0) : alpha ? 6 : 2;
    pixels = new Uint8Array(width * height * bpp);
    for (let i = 0, o = 0; i < data.length; i += 4) {
      const r = data[i] as number;
      const g = data[i + 1] as number;
      const b = data[i + 2] as number;
      if (grey) pixels[o++] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      else {
        pixels[o++] = r;
        pixels[o++] = g;
        pixels[o++] = b;
      }
      if (alpha) pixels[o++] = data[i + 3] as number;
    }
    // One-byte pixels are filtered like the others when they are greys, not indexes.
    if (bpp === 1) type = 0;
  }
  return concat([
    SIGNATURE,
    header(width, height, type, interlace),
    ...extras(options),
    ...before,
    ...textChunks(options.text),
    chunk("IDAT", packed(pixels, width, height, bpp, interlace)),
    chunk("IEND"),
  ]);
}

export interface ApngFrame {
  raster: Raster;
  /** Milliseconds. */
  delay: number;
}

/** Writes frames one at a time, so that a long animation is never all in memory as pixels. */
export class ApngWriter {
  private readonly parts: Uint8Array[] = [];
  private sequence = 0;
  private count = 0;

  readonly width: number;
  readonly height: number;
  private readonly loops: number;
  private readonly options: Pick<PngOptions, "dpi" | "text">;

  constructor(
    width: number,
    height: number,
    loops = 0,
    options: Pick<PngOptions, "dpi" | "text"> = {},
  ) {
    this.width = width;
    this.height = height;
    this.loops = loops;
    this.options = options;
  }

  add({ raster, delay }: ApngFrame): void {
    checkRaster(raster);
    if (raster.width !== this.width || raster.height !== this.height) {
      throw new Error("Every frame needs the same size.");
    }
    const control = new Bytes()
      .u32(this.sequence++)
      .u32(this.width)
      .u32(this.height)
      .u32(0)
      .u32(0)
      .u16(Math.max(0, Math.min(65535, Math.round(delay))))
      .u16(1000)
      .u8(0)
      .u8(0);
    this.parts.push(chunk("fcTL", control.done()));
    const pixels = new Uint8Array(raster.data);
    const body = packed(pixels, this.width, this.height, 4, false);
    this.parts.push(
      this.count === 0
        ? chunk("IDAT", body)
        : chunk("fdAT", concat([new Bytes().u32(this.sequence++).done(), body])),
    );
    this.count++;
  }

  finish(): Uint8Array {
    if (!this.count) throw new Error("An animation needs at least one frame.");
    return concat([
      SIGNATURE,
      header(this.width, this.height, 6, false),
      ...extras(this.options),
      chunk("acTL", new Bytes().u32(this.count).u32(this.loops).done()),
      ...textChunks(this.options.text),
      ...this.parts,
      chunk("IEND"),
    ]);
  }
}
