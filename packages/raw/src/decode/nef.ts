/** Nikon NEF: plain, or Huffman-coded with or without a curve that drops fine steps. */
import { type Bytes, checkSize, damaged, RawError } from "../bytes.ts";
import { colourOf, findCamera } from "../cameras.ts";
import { flatBlack, type Mosaic, PART_LOST, quadBlack, type RawPhoto, RGGB } from "../photo.ts";
import type { Lists } from "../tiff.ts";
import { Bits } from "./bits.ts";
import { makerNote } from "./maker.ts";
import { plainSensor } from "./plain.ts";
import { balanceOf, cameraInfo, orientationOf, pictureSize, previewOf, within } from "./shared.ts";

/** Codes of the six variants: 12 bit lossy, the same after the split, lossless, then 14 bit. */
const TREES: [number[], number[]][] = [
  [
    [0, 1, 5, 1, 1, 1, 1, 1, 1, 2],
    [5, 4, 3, 6, 2, 7, 1, 0, 8, 9, 11, 10, 12],
  ],
  [
    [0, 1, 5, 1, 1, 1, 1, 1, 1, 2],
    [0x39, 0x5a, 0x38, 0x27, 0x16, 5, 4, 3, 2, 1, 0, 11, 12, 12],
  ],
  [
    [0, 1, 4, 2, 3, 1, 2],
    [5, 4, 6, 3, 7, 2, 8, 1, 9, 0, 10, 11, 12],
  ],
  [
    [0, 1, 4, 3, 1, 1, 1, 1, 1, 2],
    [5, 6, 4, 7, 8, 3, 9, 2, 1, 0, 10, 11, 12, 13, 14],
  ],
  [
    [0, 1, 5, 1, 1, 1, 1, 1, 1, 1, 2],
    [8, 0x5c, 0x4b, 0x3a, 0x29, 7, 6, 5, 4, 3, 2, 1, 0, 13, 14],
  ],
  [
    [0, 1, 4, 2, 2, 3, 1, 2],
    [7, 6, 8, 5, 9, 4, 10, 3, 11, 12, 2, 0, 1, 13, 14],
  ],
];
const TOP = 11;

/** Code length << 8 | symbol, for every start of `TOP` bits. */
function treeTable([counts, symbols]: [number[], number[]]): Uint16Array {
  const out = new Uint16Array(1 << TOP);
  let at = 0;
  let k = 0;
  counts.forEach((n, i) => {
    for (let j = 0; j < n; j++, k++) {
      const run = 1 << (TOP - i - 1);
      out.fill(((i + 1) << 8) | (symbols[k] ?? 0), at, at + run);
      at += run;
    }
  });
  return out;
}

function unpack(
  file: Bytes,
  at: number,
  end: number,
  meta: number,
  width: number,
  height: number,
  depth: number,
): { samples: Uint16Array; complete: boolean; top: number } {
  const v0 = file.u8(meta);
  const v1 = file.u8(meta + 1);
  let p = meta + 2 + (v0 === 0x49 || v1 === 0x58 ? 2110 : 0);
  let tree = v0 === 0x46 ? 2 : 0;
  if (depth === 14) tree += 3;
  const up = [0, 2].map((o) => [file.u16(p + o * 2), file.u16(p + o * 2 + 2)]) as [
    [number, number],
    [number, number],
  ];
  p += 8;
  let max = 1 << depth;
  const curve = new Uint16Array(32768);
  for (let i = 0; i < curve.length; i++) curve[i] = i;
  const size = file.u16(p);
  p += 2;
  let step = size > 1 ? Math.floor(max / (size - 1)) : 0;
  let split = 0;
  const newer = v1 === 0x40 && step > 3;
  if (v0 === 0x44 && (v1 === 0x20 || newer) && step > 0) {
    if (newer) {
      step /= 4;
      max /= 4;
    }
    step = Math.floor(step);
    if (step < 1 || (size - 1) * step >= curve.length) throw damaged();
    for (let i = 0; i < size; i++) curve[i * step] = file.u16(p + i * 2);
    for (let i = 0; i < max; i++) {
      const part = i % step;
      const a = curve[i - part]!;
      const b = curve[i - part + step] ?? a;
      curve[i] = Math.floor((a * (step - part) + b * part) / step);
    }
    split = file.u16(meta + 562);
  } else if (v0 !== 0x46 && size > 1 && size <= 0x4001) {
    for (let i = 0; i < size; i++) curve[i] = file.u16(p + i * 2);
    max = size;
  }
  while (max > 2 && curve[max - 2] === curve[max - 1]) max--;
  curve.fill(curve[max - 1]!, max);

  const samples = new Uint16Array(width * height);
  const bits = new Bits(file.data, at, end);
  let table = treeTable(TREES[tree]!);
  const now = [0, 0];
  let to = 0;
  for (let y = 0; y < height; y++) {
    if (split && y === split) table = treeTable(TREES[tree + 1]!);
    const above = up[y & 1]!;
    for (let x = 0; x < width; x++) {
      const found = table[bits.peek(TOP)]!;
      if (!found) return { samples, complete: false, top: curve[max - 1]! };
      bits.skip(found >> 8);
      const length = found & 15;
      const low = (found >> 4) & 15;
      let diff = 0;
      if (length > 0) {
        const read = length - low;
        diff = (((bits.take(read) << 1) + 1) << low) >> 1;
        if (!(diff & (1 << (length - 1)))) diff -= (1 << length) - (low ? 0 : 1);
      }
      const c = x & 1;
      if (x < 2) now[c] = above[c] = above[c]! + diff;
      else now[c] = now[c]! + diff;
      const v = now[c]!;
      samples[to++] = curve[v < 0 ? 0 : v > 32767 ? 32767 : v]!;
    }
    if (bits.over) return { samples, complete: false, top: curve[max - 1]! };
  }
  return { samples, complete: true, top: curve[max - 1]! };
}

export function readNef(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const raw = all
    .filter((l) => l.num(262) === 32803 && l.num(256))
    .sort((a, b) => (b.num(256) ?? 0) - (a.num(256) ?? 0))[0];
  if (!raw) {
    throw new RawError(
      all.some((l) => l.num(259) === 34713)
        ? "Small RAW from Nikon cannot be read. Use the full size."
        : "This NEF holds no RAW picture.",
    );
  }
  const width = raw.num(256) ?? 0;
  const height = raw.num(257) ?? 0;
  const depth = raw.num(258) ?? 14;
  const at = raw.num(273) ?? 0;
  const bytes = raw.all(279, 100000).reduce((a, v) => a + v, 0);
  checkSize(width, height, 1, file.length);
  const maker = makerNote(file, lists);
  const packed = raw.num(259);
  const count = width * height;
  let samples: Uint16Array;
  let complete = true;
  let white = 2 ** depth - 1;
  // Some cameras call plain files packed as well.
  if (packed === 1 || (packed === 34713 && bytes >= Math.floor((count * depth) / 8))) {
    if (bytes >= count * 2) {
      samples = plainSensor(file.data, at, width, height, 16, "word", file.little);
    } else {
      // Newer cameras fill bytes from the low bit, and may end a line with spare bytes.
      const pitch = Math.floor(bytes / height);
      const low = file.little;
      samples = plainSensor(file.data, at, width, height, depth, low ? "low" : "high", true, pitch);
    }
  } else if (packed === 34713) {
    const meta = maker?.tags.get(0x96) ?? maker?.tags.get(0x8c);
    if (!meta || meta.count < 14) throw damaged();
    if (depth !== 12 && depth !== 14)
      throw new RawError("This RAW file uses an unknown sample size.");
    const kind = maker?.tags.num(0x93);
    if (kind === 13 || kind === 14) {
      throw new RawError(
        "Nikon's High Efficiency RAW cannot be read. Set the camera to lossless compression.",
      );
    }
    const big = file.little;
    file.little = meta.little;
    try {
      const made = unpack(
        file,
        at,
        Math.min(file.length, at + bytes),
        meta.at,
        width,
        height,
        depth,
      );
      ({ samples, complete } = made);
      white = made.top;
    } finally {
      file.little = big;
    }
  } else throw new RawError("This RAW file is packed in a way Rune cannot read.");

  const camera = cameraInfo(lists);
  camera.iso ??= maker?.tags.all(2, 2)[1] || (undefined as never);
  const known = findCamera(camera.make, camera.model);
  const wb = maker?.tags.all(0x0c, 4) ?? [];
  const dark = maker?.tags.all(0x3d, 4) ?? [];
  const cells = raw.all(33422, 4);
  const order = cells.map((c) => "RGB"[c]).join("");
  const mosaic: Mosaic = RGGB(
    ["RGGB", "BGGR", "GRBG", "GBRG"].includes(order) ? (order as "RGGB") : "RGGB",
  );
  const preview = previewOf(file, all);
  const crop = maker?.tags.all(0x45, 4) ?? [];
  const active =
    crop.length === 4 && crop[2]! > width / 2
      ? within({ x: crop[0]!, y: crop[1]!, width: crop[2]!, height: crop[3]! }, width, height)
      : trimmed(samples, width, height, preview && pictureSize(file.data, preview));
  // Black is told for 14 bits, whatever the file has.
  const down = 2 ** (14 - depth);
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic,
    active,
    black: dark.length === 4 ? quadBlack(dark.map((v) => v / down)) : flatBlack(known?.black ?? 0),
    white: Math.min(white, known?.white || white),
    camera,
    colour: colourOf(
      camera.make,
      camera.model,
      wb.length === 4 ? balanceOf(wb[0]!, (wb[2]! + wb[3]!) / 2, wb[1]!) : null,
    ),
    orientation: orientationOf(main),
    baseline: 0,
    lens: null,
    preview,
    notes: complete ? [] : [PART_LOST],
  };
}

/**
 * Older files do not say which part is the picture. Covered columns at the right show themselves, as
 * all colours are the same there; within what is left, the size of the JPEG counts.
 */
function trimmed(
  samples: Uint16Array,
  width: number,
  height: number,
  jpeg: { width: number; height: number } | null,
): RawPhoto["active"] {
  const alike = (x: number): boolean => {
    const sums = [0, 0, 0, 0];
    let n = 0;
    for (let y = (height >> 3) * 2; y < height - (height >> 2); y += 6, n++) {
      for (let k = 0; k < 4; k++)
        sums[k] = sums[k]! + samples[(y + (k >> 1)) * width + x + (k & 1)]!;
    }
    const most = Math.max(...sums) / n;
    return most - Math.min(...sums) / n < 1 + most * 0.015;
  };
  let right = width - 100;
  while (right < width && ![0, 2, 4, 6].every((k) => right + k + 1 >= width || alike(right + k))) {
    right += 2;
  }
  const whole = { x: 0, y: 0, width: Math.min(right, width), height };
  if (!jpeg || jpeg.width > whole.width || jpeg.width < whole.width - 80) return whole;
  if (jpeg.height > height || jpeg.height < height - 80) return whole;
  const middle = (room: number) => (room >> 2) * 2;
  return within(
    { x: middle(whole.width - jpeg.width), y: middle(height - jpeg.height), ...jpeg },
    width,
    height,
  );
}
