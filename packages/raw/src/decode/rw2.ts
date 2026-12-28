/** Panasonic RW2, and Leica's cameras from the same maker. */
import { type Bytes, checkSize, RawError } from "../bytes.ts";
import { colourOf, findCamera } from "../cameras.ts";
import { type Mosaic, PART_LOST, quadBlack, type RawPhoto, RGGB } from "../photo.ts";
import type { Lists } from "../tiff.ts";
import { balanceOf, cameraInfo, orientationOf, previewOf, within } from "./shared.ts";

const BLOCK = 0x4000;

/** Data comes in blocks of 16 KB whose first bytes stand last. Gives one block in order. */
function block(b: Uint8Array, at: number, turn: number, out: Uint8Array): void {
  out.fill(0);
  const head = b.subarray(Math.min(b.length, at), Math.min(b.length, at + BLOCK - turn));
  const tail = b.subarray(Math.min(b.length, at + BLOCK - turn), Math.min(b.length, at + BLOCK));
  out.set(head, turn);
  out.set(tail, 0);
}

/** Fourteen pixels in sixteen bytes, read from the back: steps from the pixel two before. */
function format4(b: Uint8Array, at: number, out: Uint16Array): boolean {
  const buffer = new Uint8Array(BLOCK + 1);
  let left = 0;
  let next = at;
  const take = (n: number): number => {
    if (!left) {
      block(b, next, 0x2008, buffer.subarray(0, BLOCK));
      next += BLOCK;
    }
    left = (left - n) & 0x1ffff;
    const p = (left >> 3) ^ 0x3ff0;
    return ((buffer[p]! | (buffer[p + 1]! << 8)) >> (left & 7)) & ((1 << n) - 1);
  };
  let shift = 0;
  const before = [0, 0];
  const seen = [0, 0];
  for (let i = 0, k = 0; i < out.length; i++) {
    if (k === 0) before[0] = before[1] = seen[0] = seen[1] = 0;
    const c = k & 1;
    if (k % 3 === 2) shift = 4 >> (3 - take(2));
    if (seen[c]) {
      const j = take(8);
      if (j) {
        let v = before[c]! - (0x80 << shift);
        if (v < 0 || shift === 4) v &= ~(-1 << shift);
        before[c] = v + (j << shift);
      }
    } else {
      seen[c] = take(8);
      if (seen[c] || k > 11) before[c] = (seen[c]! << 4) | take(4);
    }
    out[i] = before[c]!;
    if (++k === 14) k = 0;
  }
  return next - BLOCK <= b.length;
}

/** Ten pixels of 12 bits or nine of 14 in sixteen bytes. */
function format5(b: Uint8Array, at: number, depth: number, out: Uint16Array): boolean {
  const buffer = new Uint8Array(BLOCK);
  const per = depth === 12 ? 10 : 9;
  const mask = (1 << depth) - 1;
  let i = 0;
  let next = at;
  while (i < out.length) {
    block(b, next, 0x2008, buffer);
    next += BLOCK;
    for (let p = 0; p < BLOCK && i < out.length; p += 16) {
      let acc = 0;
      let have = 0;
      let q = p;
      for (let k = 0; k < per && i < out.length; k++) {
        while (have < depth) {
          acc |= buffer[q++]! << have;
          have += 8;
        }
        out[i++] = acc & mask;
        acc >>>= depth;
        have -= depth;
      }
    }
  }
  return next - BLOCK < b.length;
}

/** Eleven pixels in sixteen bytes, read from the back: two whole, then steps with a scale for three. */
function format6(
  b: Uint8Array,
  at: number,
  width: number,
  height: number,
  out: Uint16Array,
): boolean {
  const packets = Math.floor(width / 11);
  const pitch = packets * 16;
  for (let y = 0; y < height; y++) {
    if (at + (y + 1) * pitch > b.length) return false;
    for (let n = 0; n < packets; n++) {
      let p = at + y * pitch + n * 16 + 15;
      let acc = 0;
      let have = 0;
      const take = (count: number): number => {
        while (have < count) {
          acc = (acc << 8) | b[p--]!;
          have += 8;
        }
        have -= count;
        return (acc >>> have) & ((1 << count) - 1);
      };
      const first = [0, 0];
      const last = [0, 0];
      let scale = 0;
      let base = 0;
      for (let k = 0; k < 11; k++) {
        const c = k & 1;
        if (k % 3 === 2) {
          const s = take(2);
          base = 0x200 << (s === 3 ? 4 : s);
          scale = 1 << (s === 3 ? 4 : s);
        }
        let v = take(k < 2 ? 14 : 10);
        if (first[c]) {
          v *= scale;
          if (base < 0x2000 && last[c]! > base) v += last[c]! - base;
          last[c] = v;
        } else {
          first[c] = v;
          if (v) last[c] = v;
          else v = last[c]!;
        }
        out[y * width + n * 11 + k] = v > 15 ? Math.min(v - 15, 16383) : 0;
      }
    }
  }
  return true;
}

export function readRw2(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const width = main.num(2) ?? 0;
  const height = main.num(3) ?? 0;
  checkSize(width, height, 1, file.length);
  const at = main.num(0x118) ?? main.num(273) ?? 0;
  const format = main.num(0x2d) ?? 4;
  const depth = main.num(10) ?? 12;
  const samples = new Uint16Array(width * height);
  let complete = true;
  if (format === 4) complete = format4(file.data, at, samples);
  else if (format === 5 && (depth === 12 || depth === 14)) {
    complete = format5(file.data, at, depth, samples);
  } else if (format === 6) complete = format6(file.data, at, width, height, samples);
  else throw new RawError("This newer kind of RW2 cannot be read yet. Convert it to DNG first.");
  const [top = 0, left = 0, bottom = height, right = width] = [4, 5, 6, 7].map((t) => main.num(t));
  const pattern = main.num(9) ?? 1;
  const order = (["RGGB", "GRBG", "GBRG", "BGGR"] as const)[pattern - 1] ?? "RGGB";
  const mosaic: Mosaic = RGGB(order);
  const dark = [0x1c, 0x1d, 0x1e].map((t) => main.num(t) ?? 0);
  const [r, g, b] = [0x24, 0x25, 0x26].map((t) => main.num(t) ?? 0) as [number, number, number];
  // The JPEG inside knows the shot; the list outside only the sensor.
  const jpeg = main.get(0x2e);
  const camera = cameraInfo(lists);
  const known = findCamera(camera.make, camera.model);
  camera.iso ??= main.num(0x17) || (undefined as never);
  const colour = colourOf(camera.make, camera.model, g ? balanceOf(r, g, b) : null);
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic,
    active: within({ x: left, y: top, width: right - left, height: bottom - top }, width, height),
    // Every number but the newest kind stands 15 higher than the camera says.
    black: quadBlack(Array.from(mosaic.colours, (c) => dark[c]! + (format === 6 ? 0 : 15))),
    white: known?.white || (format === 6 || depth === 14 ? 16383 : 4095),
    camera,
    colour,
    orientation: orientationOf(main),
    baseline: 0,
    lens: null,
    preview:
      jpeg && file.data[jpeg.at] === 0xff
        ? { at: jpeg.at, bytes: jpeg.count }
        : previewOf(file, all),
    notes: complete ? [] : [PART_LOST],
  };
}
