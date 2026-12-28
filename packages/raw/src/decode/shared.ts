/** Facts about the shot, and other things several makers store alike. */
import type { Bytes } from "../bytes.ts";
import type { CameraInfo, ColourInfo, RawPhoto, Rect } from "../photo.ts";
import type { Lists, Tags } from "../tiff.ts";

const positive = (v: number | undefined) =>
  v !== undefined && Number.isFinite(v) && v > 0 ? v : undefined;

export function cameraInfo({ main, all, exif }: Lists): CameraInfo {
  const tag = (id: number) => positive(exif?.num(id)) ?? positive(main.num(id));
  const word = (id: number) => exif?.text(id) || main.text(id);
  const facts = {
    lens: word(42036),
    iso: tag(34855) ?? tag(34867),
    shutter: tag(33434),
    aperture: tag(33437),
    focal: tag(37386),
    taken: word(36867) || word(306),
  };
  const make = main.text(271) || (all.find((l) => l.text(271))?.text(271) ?? "");
  return {
    make,
    model: main.text(272) || (all.find((l) => l.text(272))?.text(272) ?? ""),
    ...Object.fromEntries(Object.entries(facts).filter(([, v]) => v)),
  };
}

export function orientationOf(main: Tags): number {
  const o = main.num(274) ?? 1;
  return o >= 1 && o <= 8 ? o : 1;
}

/** Whether this is a JPEG for the eye; the lossless kind holds the sensor's numbers. */
export function isPicture(b: Uint8Array, at: number, bytes: number): boolean {
  const end = Math.min(b.length, at + bytes);
  if (b[at] !== 0xff || b[at + 1] !== 0xd8) return false;
  for (let p = at + 2; p + 4 < end && b[p] === 0xff; ) {
    const mark = b[p + 1]!;
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return mark <= 0xc2;
    p += mark === 0xff ? 1 : 2 + ((b[p + 2]! << 8) | b[p + 3]!);
  }
  return false;
}

/** Width and height a JPEG says it has. */
export function pictureSize(
  b: Uint8Array,
  { at, bytes }: { at: number; bytes: number },
): { width: number; height: number } | null {
  for (let p = at + 2; p + 9 < at + bytes && b[p] === 0xff; ) {
    const mark = b[p + 1]!;
    if (mark >= 0xc0 && mark <= 0xc2) {
      return { height: (b[p + 5]! << 8) | b[p + 6]!, width: (b[p + 7]! << 8) | b[p + 8]! };
    }
    p += mark === 0xff ? 1 : 2 + ((b[p + 2]! << 8) | b[p + 3]!);
  }
  return null;
}

/** Largest JPEG named by any list. */
export function previewOf(file: Bytes, all: readonly Tags[]): RawPhoto["preview"] {
  let best: RawPhoto["preview"] = null;
  const offer = (at: number | undefined, bytes: number | undefined) => {
    if (!at || !bytes || at + bytes > file.length || bytes < 1000) return;
    if ((!best || bytes > best.bytes) && isPicture(file.data, at, bytes)) best = { at, bytes };
  };
  for (const l of all) {
    offer(l.num(513), l.num(514));
    const packed = l.num(259);
    if ((packed === 6 || packed === 7) && (l.get(273)?.count ?? 0) === 1) {
      offer(l.num(273), l.num(279));
    }
  }
  return best;
}

/** Green 1. Values that make no sense are left out rather than believed. */
export function balanceOf(r: number, g: number, b: number): ColourInfo["balance"] {
  const out: [number, number, number] = [r / g, 1, b / g];
  return out.every((v) => Number.isFinite(v) && v > 0.05 && v < 20) ? out : null;
}

/** Keeps a rectangle inside the sensor, or gives the whole sensor. */
export function within(r: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.round(r.x));
  const y = Math.max(0, Math.round(r.y));
  const w = Math.min(Math.round(r.width), width - x);
  const h = Math.min(Math.round(r.height), height - y);
  return w >= 16 && h >= 16 ? { x, y, width: w, height: h } : { x: 0, y: 0, width, height };
}

/**
 * Middle value of samples in a masked part, for each place of a two by two pattern. The middle, not
 * the mean, as light may leak in at the edge.
 */
export function maskedBlack(
  samples: Uint16Array,
  width: number,
  part: Rect,
): [number, number, number, number] | null {
  if (part.width < 4 || part.height < 16) return null;
  const counts = new Uint32Array(65536);
  const out: number[] = [];
  for (let k = 0; k < 4; k++) {
    counts.fill(0);
    let n = 0;
    for (let y = part.y; y < part.y + part.height; y++) {
      if ((y & 1) !== k >> 1) continue;
      for (let x = part.x; x < part.x + part.width; x++) {
        if ((x & 1) !== (k & 1)) continue;
        counts[samples[y * width + x]!]!++;
        n++;
      }
    }
    // Between the quarters, the mean: finer than one step.
    let sum = 0;
    let used = 0;
    for (let v = 0, seen = 0; v < counts.length && seen < n * 0.75; v++) {
      const here =
        Math.min(counts[v]!, n * 0.75 - seen) - Math.max(0, Math.min(counts[v]!, n * 0.25 - seen));
      sum += v * here;
      used += here;
      seen += counts[v]!;
    }
    if (!used) return null;
    out.push(sum / used);
  }
  return out as [number, number, number, number];
}
