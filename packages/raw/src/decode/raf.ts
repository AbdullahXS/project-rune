/** Fujifilm RAF: a header of its own around a JPEG and a small TIFF. */
import { type Bytes, checkSize, damaged, RawError } from "../bytes.ts";
import { colourOf } from "../cameras.ts";
import {
  flatBlack,
  type LensData,
  type Mosaic,
  PART_LOST,
  type Radial,
  type RawPhoto,
  RGGB,
} from "../photo.ts";
import { type Lists, readTags, readTiff, type Tags } from "../tiff.ts";
import { unpackFuji } from "./fuji.ts";
import { plainSensor } from "./plain.ts";
import { balanceOf, cameraInfo, orientationOf, within } from "./shared.ts";

/** Fujifilm's lens corrections: distances from the middle, then a percentage at each. */
export function fujiLens(raw: Tags): LensData | null {
  const out: LensData = {};
  const split = (tag: number, parts: number): number[][] | null => {
    const v = raw.all(tag, 128);
    const n = (v.length - 1) / parts;
    if (!Number.isInteger(n) || n < 2) return null;
    return Array.from({ length: parts }, (_, p) => v.slice(1 + p * n, 1 + (p + 1) * n));
  };
  const rising = (v: number[]) => v.every((x, i) => i === 0 || x > v[i - 1]!);
  /** `middle`: the value in the middle of the picture, which the file leaves out. */
  const table = (at: number[], by: number[], middle: number): Radial => {
    const whole = at[0]! > 0;
    return {
      at: Float64Array.from(whole ? [0, ...at] : at),
      by: Float64Array.from(whole ? [middle, ...by] : by),
    };
  };
  const read = (r: Radial, x: number) => {
    let i = 1;
    while (i < r.at.length - 1 && r.at[i]! < x) i++;
    const f = Math.max(0, Math.min(1, (x - r.at[i - 1]!) / (r.at[i]! - r.at[i - 1]!)));
    return r.by[i - 1]! + (r.by[i]! - r.by[i - 1]!) * f;
  };
  const bend = split(0xf00b, 2);
  if (bend && rising(bend[0]!) && bend[1]!.every((v) => Math.abs(v) < 40)) {
    const all = table(
      bend[0]!,
      bend[1]!.map((v) => 1 + v / 100),
      1,
    );
    const fringe = split(0xf00f, 3);
    const good = fringe && rising(fringe[0]!);
    const side = (p: number): Radial => {
      if (!good) return all;
      const f = table(fringe[0]!, fringe[p]!, 0);
      return table(
        [...all.at],
        Array.from(all.by, (v, i) => v * (1 + read(f, all.at[i]!))),
        1,
      );
    };
    out.radial = [side(1), all, side(2)];
  }
  const shade = split(0xf010, 2);
  if (shade && rising(shade[0]!) && shade[1]!.every((v) => v > 5 && v <= 200)) {
    out.shading = table(
      shade[0]!,
      shade[1]!.map((v) => 100 / v),
      1,
    );
  }
  return out.radial || out.shading ? out : null;
}

function turnedWords(file: Bytes, at: number, bytes: number): Uint8Array {
  const out = file.part(at, bytes - (bytes % 4)).slice();
  for (let i = 0; i < out.length; i += 4) {
    const [a, b, c, d] = [out[i]!, out[i + 1]!, out[i + 2]!, out[i + 3]!];
    out[i] = d;
    out[i + 1] = c;
    out[i + 2] = b;
    out[i + 3] = a;
  }
  return out;
}

export function readRaf(file: Bytes): RawPhoto {
  const big = (at: number) => file.u32(at, false);
  const jpegAt = big(0x54);
  const jpegBytes = big(0x58);
  const facts = new Map<number, number>();
  let p = big(0x5c);
  const count = Math.min(big(p), 255);
  p += 4;
  for (let i = 0; i < count; i++) {
    const size = file.u16(p + 2, false);
    facts.set(file.u16(p, false), p + 4);
    p += 4 + size;
  }
  const pair = (tag: number): [number, number] | null => {
    const at = facts.get(tag);
    return at === undefined ? null : [file.u16(at, false), file.u16(at + 2, false)];
  };

  const base = big(0x64);
  file.need(base, 8);
  const order = file.u16(base, true);
  if (order !== 0x4949)
    throw new RawError("This early kind of RAF cannot be read. Convert it to DNG first.");
  file.little = true;
  const outer = readTags(file, base + file.u32(base + 4), base).tags;
  const inner = outer.num(0xf000);
  const raw = inner ? readTags(file, base + inner, base).tags : outer;
  const width = raw.num(0xf001) ?? 0;
  const height = raw.num(0xf002) ?? 0;
  const depth = raw.num(0xf003) ?? 14;
  const at = (raw.num(0xf007) ?? 0) + base;
  const bytes = raw.num(0xf008) ?? 0;
  checkSize(width, height, 1, file.length);

  let mosaic: Mosaic;
  const cross = facts.get(0x131);
  const [top, left] = pair(0x110) ?? [0, 0];
  if (cross !== undefined) {
    // Told backwards, from the sensor's corner.
    mosaic = {
      width: 6,
      height: 6,
      colours: Uint8Array.from({ length: 36 }, (_, i) => file.u8(cross + 35 - i) & 3),
    };
    if (mosaic.colours.some((c) => c > 2)) throw damaged();
  } else mosaic = RGGB("RGGB");

  const count2 = width * height;
  let samples: Uint16Array;
  let complete = true;
  if (bytes >= count2 * 2) samples = plainSensor(file.data, at, width, height, 16, "word", true);
  else if (bytes >= Math.floor((count2 * depth) / 8)) {
    // 14 bits fill words of four bytes from the top, and the words are stored low byte first.
    const words = depth === 14 ? turnedWords(file, at, bytes) : null;
    samples = words
      ? plainSensor(words, 0, width, height, depth, "high", true)
      : plainSensor(file.data, at, width, height, depth, "low", true);
  } else ({ samples, complete } = unpackFuji(file, at, width, height, mosaic));

  const [h, w] = pair(0x111) ?? [height, width];
  // The facts about the shot are in the JPEG.
  let lists: Lists | null = null;
  try {
    for (let q = jpegAt + 2; q + 10 < jpegAt + Math.min(jpegBytes, 70000); ) {
      if (file.u8(q) !== 0xff) break;
      const size = file.u16(q + 2, false);
      if (file.u8(q + 1) === 0xe1 && file.text(q + 4, 4) === "Exif") {
        lists = readTiff(file, q + 10);
        break;
      }
      q += 2 + size;
    }
  } catch {
    // The picture can be shown without them.
  }
  const camera = lists ? cameraInfo(lists) : { make: "FUJIFILM", model: file.text(0x1c, 32) };
  const wb = raw.all(0xf00e, 3);
  const dark = raw.all(0xf00a, 36);
  const bias = facts.get(0x9650);
  const lowered = bias === undefined ? 0 : file.i16(bias, false) / (file.i16(bias + 2, false) || 1);
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic,
    active: within({ x: left, y: top, width: w, height: h }, width, height),
    black: flatBlack(dark.length ? dark.reduce((a, v) => a + v, 0) / dark.length : 1024),
    white: 2 ** depth - 1,
    camera,
    colour: colourOf(
      camera.make,
      camera.model,
      wb.length === 3 ? balanceOf(wb[1]!, wb[0]!, wb[2]!) : null,
    ),
    orientation: lists ? orientationOf(lists.main) : 1,
    baseline: Math.abs(lowered) <= 4 ? -lowered : 0,
    lens: fujiLens(raw),
    preview:
      jpegAt + jpegBytes <= file.length && file.data[jpegAt] === 0xff
        ? { at: jpegAt, bytes: jpegBytes }
        : null,
    notes: complete ? [] : [PART_LOST],
  };
}
