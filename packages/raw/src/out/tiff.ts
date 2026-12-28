/** A TIFF of 16 bits a colour, for work in other programs. Lines are handed over in bands. */
import type { CameraInfo } from "../photo.ts";

export interface TiffPlan {
  width: number;
  height: number;
  /** Lines in one band; the last may have fewer. */
  rows: number;
  icc: Uint8Array;
  camera?: CameraInfo;
}

/** Everything before the pixels. The bands follow in order, each packed by `tiffBand`. */
export function tiffHead({ width, height, rows, icc, camera }: TiffPlan): Uint8Array<ArrayBuffer> {
  const bands = Math.ceil(height / rows);
  const line = width * 6;
  const text = (s: string) => Uint8Array.from(`${s}\0`, (c) => c.charCodeAt(0));
  const longs = (values: number[]) => new Uint8Array(Uint32Array.from(values).buffer);
  const shorts = (values: number[]) => new Uint8Array(Uint16Array.from(values).buffer);
  const build = (first: number): [number, number, number, Uint8Array][] => {
    const sizes = Array.from({ length: bands }, (_, i) => Math.min(rows, height - i * rows) * line);
    const starts: number[] = [];
    let at = first;
    for (const size of sizes) {
      starts.push(at);
      at += size;
    }
    const tags: [number, number, number, Uint8Array][] = [
      [256, 4, 1, longs([width])],
      [257, 4, 1, longs([height])],
      [258, 3, 3, shorts([16, 16, 16])],
      [259, 3, 1, shorts([1])],
      [262, 3, 1, shorts([2])],
      [273, 4, bands, longs(starts)],
      [274, 3, 1, shorts([1])],
      [277, 3, 1, shorts([3])],
      [278, 4, 1, longs([rows])],
      [279, 4, bands, longs(sizes)],
      [282, 5, 1, longs([300, 1])],
      [283, 5, 1, longs([300, 1])],
      [296, 3, 1, shorts([2])],
      [34675, 7, icc.length, icc],
    ];
    if (camera?.model) {
      const model = text(camera.model.slice(0, 100));
      tags.push([272, 2, model.length, model]);
      const make = text(camera.make.slice(0, 100));
      tags.push([271, 2, make.length, make]);
    }
    return tags.sort((a, b) => a[0] - b[0]);
  };
  const outside = (n: number) => (n > 4 ? n + (n & 1) : 0);
  const tags = build(0);
  const table = 8 + 2 + tags.length * 12 + 4;
  const size = tags.reduce((sum, t) => sum + outside(t[3].length), table);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out.set([73, 73, 42, 0, 8]);
  v.setUint16(8, tags.length, true);
  let spare = table;
  build(size).forEach(([tag, type, count, data], i) => {
    const at = 10 + i * 12;
    v.setUint16(at, tag, true);
    v.setUint16(at + 2, type, true);
    v.setUint32(at + 4, count, true);
    if (data.length <= 4) out.set(data, at + 8);
    else {
      v.setUint32(at + 8, spare, true);
      out.set(data, spare);
      spare += outside(data.length);
    }
  });
  return out;
}

/** Red, green and blue of pixels that also have an opaque fourth value. */
export function tiffBand(pixels: Uint16Array): Uint8Array<ArrayBuffer> {
  const n = pixels.length / 4;
  const out = new Uint16Array(n * 3);
  for (let i = 0, k = 0; i < n * 3; i += 3, k += 4) out.set(pixels.subarray(k, k + 3), i);
  return new Uint8Array(out.buffer);
}
