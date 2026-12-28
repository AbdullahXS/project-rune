/** A small picture straight from the sensor, without putting three colours in each pixel first. */
import type { Rect } from "../photo.ts";
import { type Planes, planes } from "./demosaic.ts";
import type { Sensor } from "./sensor.ts";

/**
 * Each pixel of the result is the mean of `by` × `by` pixels and, falling away, of those around
 * them. The weights fall evenly over whole repeats of the pattern: then each colour's middle of weight
 * is the same, and edges show no coloured fringes.
 */
export function binned(
  sensor: Sensor,
  by: number,
  rebuild: boolean,
): { p: Planes; w: number; h: number } {
  const { active, planes: count, mosaic } = sensor.photo;
  const w = Math.floor(active.width / by);
  const h = Math.floor(active.height / by);
  const n = w * h;
  const p = planes(n);
  const out = [p.r, p.g, p.b];
  const weight = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  // X-Trans nearly repeats after three pixels already.
  const period = mosaic?.width === 6 ? 3 : 2;
  const reach = count === 3 ? by / 2 : period * Math.ceil(by / period);
  const rows = 48;
  const strip = new Float32Array(active.width * (rows + 4) * count);
  const { width } = active;
  /** Share of a pixel `d` away from the middle of one of the result. */
  const falls = (d: number) => (count === 3 ? (d < reach ? 1 : 0) : Math.max(0, 1 - d / reach));
  const most = Math.ceil((2 * reach) / by);
  const first = new Int32Array(width);
  const share = new Float32Array(width * most);
  for (let x = 0; x < width; x++) {
    first[x] = Math.ceil((x + 0.5 - reach) / by - 0.5);
    for (let k = 0; k < most; k++) {
      share[x * most + k] = falls(Math.abs((first[x]! + k + 0.5) * by - (x + 0.5)));
    }
  }
  // Each line is gathered across first, then added to the lines of the result it counts for.
  const kinds = new Uint8Array(width);
  const room = most + 2;
  const lines = [0, 1, 2].map(() => new Float32Array(w + 2 * room));
  const shares = [0, 1, 2].map(() => new Float32Array(w + 2 * room));
  for (let top = 0; top < active.height; top += rows) {
    const many = Math.min(rows, active.height - top);
    const rect: Rect = { x: active.x, y: active.y + top - 2, width, height: many + 4 };
    const size = width * rect.height;
    const three = [0, 1, 2].map((c) => strip.subarray(c * size, (c + 1) * size));
    if (count === 3) {
      sensor.colours(rect, { r: three[0]!, g: three[1]!, b: three[2]! });
      sensor.highlights.colours(rect, three, rebuild);
    } else {
      sensor.mosaic(rect, strip);
      sensor.highlights.mosaic(rect, strip, rebuild);
    }
    for (let j = 0; j < many; j++) {
      const y = top + j;
      const from = (j + 2) * width;
      for (let c = 0; c < 3; c++) {
        lines[c]!.fill(0);
        shares[c]!.fill(0);
      }
      if (count === 1) {
        for (let x = 0; x < 12; x++) kinds[x] = sensor.colourAt(active.x + x, active.y + y);
        for (let x = 12; x < width; x++) kinds[x] = kinds[x - 12]!;
      }
      for (let q = 0; q < count; q++) {
        const values = count === 3 ? three[q]! : strip;
        for (let x = 0; x < width; x++) {
          const c = count === 3 ? q : kinds[x]!;
          const line = lines[c]!;
          const sum = shares[c]!;
          const v = values[from + x]!;
          const o = first[x]! + room;
          for (let k = 0; k < most; k++) {
            const s = share[x * most + k]!;
            line[o + k] = line[o + k]! + s * v;
            sum[o + k] = sum[o + k]! + s;
          }
        }
      }
      const above = Math.ceil((y + 0.5 - reach) / by - 0.5);
      for (let oy = Math.max(0, above); oy < Math.min(h, above + most); oy++) {
        const s = falls(Math.abs((oy + 0.5) * by - (y + 0.5)));
        if (s <= 0) continue;
        for (let c = 0; c < 3; c++) {
          const line = lines[c]!;
          const sum = shares[c]!;
          const a = out[c]!;
          const b = weight[c]!;
          for (let x = 0, i = oy * w; x < w; x++, i++) {
            a[i] = a[i]! + s * line[x + room]!;
            b[i] = b[i]! + s * sum[x + room]!;
          }
        }
      }
    }
  }
  for (let c = 0; c < 3; c++) {
    const a = out[c]!;
    const s = weight[c]!;
    for (let i = 0; i < n; i++) a[i] = Math.max(0, a[i]! / (s[i]! || 1));
  }
  return { p, w, h };
}
