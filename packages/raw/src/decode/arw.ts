/** Sony ARW: plain, lossless in tiles, or squeezed to 8 bits a pixel. */
import { Bytes, checkSize, damaged, RawError } from "../bytes.ts";
import { colourOf } from "../cameras.ts";
import {
  flatBlack,
  type LensData,
  PART_LOST,
  quadBlack,
  type Radial,
  type RawPhoto,
  RGGB,
} from "../photo.ts";
import { type Lists, readTags, type Tags } from "../tiff.ts";
import { makerNote } from "./maker.ts";
import { plainSensor } from "./plain.ts";
import { balanceOf, cameraInfo, orientationOf, previewOf, within } from "./shared.ts";
import { readTiles } from "./tiles.ts";

/** Sixteen pixels of one colour in sixteen bytes: the lightest, the darkest, and steps between. */
function squeezed(b: Uint8Array, at: number, width: number, height: number, curve: Uint16Array) {
  if (at + width * height > b.length) throw damaged();
  const out = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    let p = at + y * width;
    for (let x = 0; x + 32 <= width; x += 32) {
      for (let c = 0; c < 2; c++, p += 16) {
        const head = b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24);
        const max = head & 0x7ff;
        const min = (head >>> 11) & 0x7ff;
        const high = (head >>> 22) & 15;
        const low = (head >>> 26) & 15;
        let shift = 0;
        while (shift < 4 && 0x80 << shift <= max - min) shift++;
        let bit = 30;
        for (let i = 0; i < 16; i++) {
          let v: number;
          if (i === high) v = max;
          else if (i === low) v = min;
          else {
            const q = p + (bit >> 3);
            const two = b[q]! | ((q + 1 < b.length ? b[q + 1]! : 0) << 8);
            v = (((two >> (bit & 7)) & 0x7f) << shift) + min;
            if (v > 0x7ff) v = 0x7ff;
            bit += 7;
          }
          out[y * width + x + c + i * 2] = curve[v << 1]!;
        }
      }
    }
  }
  return out;
}

function curveOf(raw: Tags): Uint16Array {
  const knots = [0, ...raw.all(0x7010, 4).map((v) => (v >> 2) & 0xfff), 4095];
  const curve = new Uint16Array(4096);
  for (let i = 0; i < knots.length - 1; i++) {
    for (let j = knots[i]! + 1; j <= knots[i + 1]!; j++) curve[j] = curve[j - 1]! + (1 << i);
  }
  return curve;
}

/** The part of the file Sony scrambles. */
function unscramble(data: Uint8Array, key: number): Uint8Array {
  const out = data.slice();
  const v = new DataView(out.buffer);
  const pad = new Uint32Array(128);
  let k = key;
  for (let p = 0; p < 4; p++) pad[p] = k = (Math.imul(k, 48828125) + 1) >>> 0;
  pad[3] = (pad[3]! << 1) | ((pad[0]! ^ pad[2]!) >>> 31);
  for (let p = 4; p < 127; p++) {
    pad[p] = ((pad[p - 4]! ^ pad[p - 2]!) << 1) | ((pad[p - 3]! ^ pad[p - 1]!) >>> 31);
  }
  const view = new DataView(pad.buffer);
  for (let p = 0; p < 127; p++) view.setUint32(p * 4, pad[p]!, false);
  for (let i = 0, p = 127; i + 4 <= out.length; i += 4, p++) {
    const next = pad[(p + 1) & 127]! ^ pad[(p + 65) & 127]!;
    pad[p & 127] = next;
    v.setUint32(i, (v.getUint32(i, true) ^ next) >>> 0, true);
  }
  return out;
}

/** White balance and black of older cameras are in there. */
function hidden(file: Bytes, main: Tags): Tags | null {
  try {
    const place = main.get(50740);
    if (!place) return null;
    const outer = readTags(file, file.u32(place.at)).tags;
    const [from, size, lock] = [outer.num(0x7200), outer.num(0x7201), outer.get(0x7221)];
    if (!from || !size || !lock || size > 1 << 20) return null;
    const key = file.u32(lock.at);
    // Offsets in it are those of the file, so it is put back at its place.
    const clear = unscramble(file.part(from, size), key);
    const whole = new Uint8Array(from + size);
    whole.set(clear, from);
    return readTags(new Bytes(whole, file.little), from).tags;
  } catch {
    return null;
  }
}

/** Sony's lens corrections: one number for each of 11 or 16 distances from the middle. */
export function sonyLens(raw: Tags): LensData | null {
  const list = (tag: number) => {
    const v = raw.all(tag, 64);
    const n = v[0] ?? 0;
    return n >= 2 && n <= 32 && v.length > n ? v.slice(1, n + 1) : null;
  };
  const bend = list(0x7037);
  const fringe = raw.all(0x7035, 65);
  const shade = list(0x7032);
  const n = bend?.length ?? shade?.length ?? 0;
  if (!n) return null;
  const at = Float64Array.from({ length: n }, (_, i) => (i + 0.5) / (n - 1));
  const out: LensData = {};
  if (bend) {
    const sides = fringe[0] === n * 2 && fringe.length > n * 2;
    const make = (offset: number | null): Radial => ({
      at,
      by: Float64Array.from(bend, (v, i) => {
        const side = offset === null || !sides ? 0 : fringe[1 + offset + i]!;
        return (v / 16384 + 1) * (side / 2097152 + 1);
      }),
    });
    const three: [Radial, Radial, Radial] = [make(0), make(null), make(n)];
    if (three.every((r) => r.by.every((v) => v > 0.5 && v < 2))) out.radial = three;
  }
  if (shade?.length === n) {
    const by = Float64Array.from(shade, (v) => 1 / 2 ** (0.5 - 2 ** (v / 8192 - 1)));
    if (by.every((v) => v > 0.2 && v < 32)) out.shading = { at, by };
  }
  return out.radial || out.shading ? out : null;
}

export function readArw(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const raw = all
    .filter((l) => l.num(262) === 32803 || l.num(259) === 32767)
    .sort((a, b) => (b.num(256) ?? 0) - (a.num(256) ?? 0))[0];
  if (!raw) throw new RawError("This ARW holds no full-size RAW picture that Rune can read.");
  const width = raw.num(256) ?? 0;
  const height = raw.num(257) ?? 0;
  checkSize(width, height, 1, file.length);
  const at = raw.num(273) ?? 0;
  const bytes = raw.num(279) ?? 0;
  const packed = raw.num(259);
  let samples: Uint16Array;
  let complete = true;
  if (packed === 32767) {
    // The oldest kind has as many bits as pixels need at random; it looks the same otherwise.
    if (bytes !== width * height) {
      if (bytes === width * height * 2)
        samples = plainSensor(file.data, at, width, height, 16, "word", true);
      else throw new RawError("This early kind of ARW cannot be read. Convert it to DNG first.");
    } else samples = squeezed(file.data, at, width, height, curveOf(raw));
  } else if (packed === 1) {
    samples = plainSensor(file.data, at, width, height, 16, "word", file.little);
  } else {
    ({ samples, complete } = readTiles(raw, { width, height, planes: 1, bits: 14, table: null }));
  }
  const inside = hidden(file, main);
  const from = (tag: number, count: number) => {
    const own = raw.all(tag, count);
    return own.length === count ? own : (inside?.all(tag, count) ?? []);
  };
  const wb = from(0x7313, 4);
  const older = from(0x7303, 4);
  const dark = from(0x7310, 4);
  const camera = cameraInfo(lists);
  // Black and white are told for 14 bits, which plain 12-bit files are not.
  const deep = packed === 1 && (raw.num(258) ?? 14) === 12 ? 4 : 1;
  // Older files do not say where the picture begins; their JPEG begins twelve pixels in.
  const [cx = 12, cy = 12] = raw.all(0x74c7, 2);
  const crop = raw.all(0x74c8, 2);
  const shown = [lists.exif?.num(40962) ?? 0, lists.exif?.num(40963) ?? 0] as const;
  const size = crop[0] && crop[1] ? crop : shown;
  const active =
    size[0]! > width / 2 && size[1]! > height / 2 && size[0]! <= width && size[1]! <= height
      ? within({ x: cx, y: cy, width: size[0]!, height: size[1]! }, width, height)
      : { x: 0, y: 0, width: width - 24, height };
  const lens = makerNote(file, lists)?.tags;
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic: RGGB("RGGB"),
    active,
    black: dark.length === 4 ? quadBlack(dark.map((v) => v / deep)) : flatBlack(512 / deep),
    white: (raw.num(0x787f) ?? inside?.num(0x787f) ?? 16383) / deep,
    camera: { ...camera, ...(!camera.lens && lens?.text(0xb02a) && { lens: lens.text(0xb02a) }) },
    colour: colourOf(
      camera.make,
      camera.model,
      wb.length === 4
        ? balanceOf(wb[0]!, (wb[1]! + wb[2]!) / 2, wb[3]!)
        : older.length === 4
          ? balanceOf(older[1]!, (older[0]! + older[3]!) / 2, older[2]!)
          : null,
    ),
    orientation: orientationOf(main),
    baseline: 0,
    lens: sonyLens(raw),
    preview: previewOf(file, all),
    notes: complete ? [] : [PART_LOST],
  };
}
