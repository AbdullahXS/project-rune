/** TIFF for print and archives: RGB, grey or CMYK, 8 bit, deflate or raw. */
import { zlibSync } from "fflate";
import { Bytes, checkRaster, hasTransparency, type Raster } from "./bytes.ts";

export interface TiffOptions {
  colour?: "rgb" | "grey" | "cmyk";
  compress?: boolean;
  dpi?: number | undefined;
  /** An RGB colour profile for numbers that are not sRGB. */
  icc?: Uint8Array | undefined;
  /** Turns one sRGB colour into four inks from 0 to 1; needed for `cmyk`. */
  cmyk?: (r: number, g: number, b: number, out: Float64Array) => void;
  /** The ICC profile the CMYK numbers belong to. */
  profile?: Uint8Array | undefined;
  text?: { title?: string; software?: string } | undefined;
}

const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;
const ASCII = 2;
const UNDEFINED = 7;

export function writeTiff(raster: Raster, options: TiffOptions = {}): Uint8Array {
  checkRaster(raster);
  const { width, height, data } = raster;
  const { colour = "rgb", compress = true, dpi = 96 } = options;
  const alpha = colour !== "cmyk" && hasTransparency(raster);
  const inks = colour === "cmyk" ? 4 : colour === "grey" ? 1 : 3;
  const samples = inks + Number(alpha);
  const pixels = new Uint8Array(width * height * samples);
  const out4 = new Float64Array(4);
  const cache = new Map<number, number>();
  for (let i = 0, o = 0; i < data.length; i += 4) {
    const r = data[i] as number;
    const g = data[i + 1] as number;
    const b = data[i + 2] as number;
    if (colour === "cmyk") {
      if (!options.cmyk) throw new Error("CMYK needs a conversion.");
      // CMYK has no transparency: see-through parts lie on white paper.
      const a = (data[i + 3] as number) / 255;
      const over = (v: number) => Math.round(v * a + 255 * (1 - a));
      const key = (over(r) << 16) | (over(g) << 8) | over(b);
      let found = cache.get(key);
      if (found === undefined) {
        options.cmyk(key >> 16, (key >> 8) & 255, key & 255, out4);
        found = 0;
        for (let c = 0; c < 4; c++) found = found * 256 + Math.round(out4[c]! * 255);
        cache.set(key, found);
      }
      pixels[o++] = Math.floor(found / 16777216);
      pixels[o++] = (found >>> 16) & 255;
      pixels[o++] = (found >>> 8) & 255;
      pixels[o++] = found & 255;
    } else if (colour === "grey") {
      pixels[o++] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    } else {
      pixels[o++] = r;
      pixels[o++] = g;
      pixels[o++] = b;
    }
    if (alpha) pixels[o++] = data[i + 3] as number;
  }
  const strip = compress ? zlibSync(pixels, { level: 6 }) : pixels;

  const profile = colour === "rgb" ? options.icc : options.profile;
  type Entry = [tag: number, type: number, values: number[] | Uint8Array];
  const string = (v: string) => new TextEncoder().encode(`${v}\0`);
  const entries: Entry[] = [
    [256, LONG, [width]],
    [257, LONG, [height]],
    [258, SHORT, new Array(samples).fill(8)],
    [259, SHORT, [compress ? 8 : 1]],
    [262, SHORT, [colour === "cmyk" ? 5 : colour === "grey" ? 1 : 2]],
    ...(options.text?.title ? [[270, ASCII, string(options.text.title)] as Entry] : []),
    [273, LONG, [0]],
    [277, SHORT, [samples]],
    [278, LONG, [height]],
    [279, LONG, [strip.length]],
    [282, RATIONAL, [Math.round(dpi * 1000), 1000]],
    [283, RATIONAL, [Math.round(dpi * 1000), 1000]],
    [284, SHORT, [1]],
    [296, SHORT, [2]],
    ...(options.text?.software ? [[305, ASCII, string(options.text.software)] as Entry] : []),
    ...(colour === "cmyk" ? [[332, SHORT, [1]] as Entry] : []),
    // The extra sample is transparency that the colours have not been multiplied by.
    ...(alpha ? [[338, SHORT, [2]] as Entry] : []),
    ...(profile ? [[34675, UNDEFINED, profile] as Entry] : []),
  ];

  const size = (type: number) =>
    type === SHORT ? 2 : type === LONG ? 4 : type === RATIONAL ? 8 : 1;
  const body = (type: number, values: number[] | Uint8Array) => {
    if (values instanceof Uint8Array) return values;
    const b = new Bytes();
    for (const v of values) type === SHORT ? b.u16(v, true) : b.u32(v, true);
    return b.done();
  };
  const directory = 8;
  let at = directory + 2 + entries.length * 12 + 4;
  const packed = entries.map(([tag, type, values]) => {
    const bytes = body(type, values);
    const count = bytes.length / size(type);
    const offset = bytes.length > 4 ? at : 0;
    if (offset) at += bytes.length + (bytes.length % 2);
    return { tag, type, count, bytes, offset };
  });
  const stripAt = at;
  const out = new Bytes().text("II").u16(42, true).u32(directory, true).u16(entries.length, true);
  for (const e of packed) {
    out.u16(e.tag, true).u16(e.type, true).u32(e.count, true);
    if (e.tag === 273) out.u32(stripAt, true);
    else if (e.offset) out.u32(e.offset, true);
    else out.put(e.bytes).put(new Uint8Array(4 - e.bytes.length));
  }
  out.u32(0, true);
  for (const e of packed) if (e.offset) out.put(e.bytes).put(new Uint8Array(e.bytes.length % 2));
  out.put(strip);
  return out.done();
}
