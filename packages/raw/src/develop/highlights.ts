/**
 * Light too bright for one or two colours of the sensor. What is missing is worked out from the
 * colours that still have room and the hue of what lies around, which a coarse map holds: it is
 * measured where nothing is full, brighter places counting more, and grown into the holes.
 */
import type { Rect } from "../photo.ts";
import type { Sensor } from "./sensor.ts";

const CELL = 24;
const NEAR = 0.98;

interface Map2 {
  w: number;
  h: number;
  /** log2 of red and of blue to green, and how sure that is. */
  red: Float32Array;
  blue: Float32Array;
  sure: Float32Array;
}

export class Highlights {
  private readonly sensor: Sensor;
  private map: Map2 | null | undefined;

  constructor(sensor: Sensor) {
    this.sensor = sensor;
  }

  /** Null when nothing in the picture is full. */
  private hues(): Map2 | null {
    if (this.map !== undefined) return this.map;
    const { width, height, planes } = this.sensor.photo;
    const { full } = this.sensor;
    const w = Math.ceil(width / CELL);
    const h = Math.ceil(height / CELL);
    const map: Map2 = {
      w,
      h,
      red: new Float32Array(w * h),
      blue: new Float32Array(w * h),
      sure: new Float32Array(w * h),
    };
    let any = false;
    const strip = new Float32Array(width * CELL * (planes === 3 ? 3 : 1));
    const sums = new Float64Array(3);
    const n = new Float64Array(3);
    for (let cy = 0; cy < h; cy++) {
      const rows = Math.min(CELL, height - cy * CELL);
      const rect: Rect = { x: 0, y: cy * CELL, width, height: rows };
      const size = width * rows;
      const three = [0, 1, 2].map((c) => strip.subarray(c * size, (c + 1) * size));
      if (planes === 3) {
        this.sensor.colours(rect, { r: three[0]!, g: three[1]!, b: three[2]! });
      } else this.sensor.mosaic(rect, strip);
      for (let cx = 0; cx < w; cx++) {
        sums.fill(0);
        n.fill(0);
        let whole = true;
        // Every second row and column pair is enough; it keeps the pattern whole.
        for (let j = 0; j < rows; j++) {
          for (let i = cx * CELL; i < Math.min(width, (cx + 1) * CELL); i++) {
            for (let p = 0; p < planes; p++) {
              const c = planes === 3 ? p : this.sensor.colourAt(i, rect.y + j);
              const v = planes === 3 ? three[p]![j * width + i]! : strip[j * width + i]!;
              if (v >= full[c]! * NEAR) whole = false;
              sums[c] = sums[c]! + v;
              n[c] = n[c]! + 1;
            }
          }
        }
        if (!whole) {
          any = true;
          continue;
        }
        const [r, g, b] = [0, 1, 2].map((c) => sums[c]! / (n[c]! || 1)) as [number, number, number];
        if (r <= 1e-4 || g <= 1e-4 || b <= 1e-4) continue;
        const i = cy * w + cx;
        map.red[i] = Math.log2(r / g);
        map.blue[i] = Math.log2(b / g);
        map.sure[i] = (Math.max(r, g, b) / Math.max(...full)) ** 2 + 1e-4;
      }
    }
    if (any) fill(map);
    this.map = any ? map : null;
    return this.map;
  }

  /** Works on a part of the mosaic in place. `rebuild` off: everything is cut at the first full colour. */
  mosaic(rect: Rect, cfa: Float32Array, rebuild: boolean): void {
    const { full } = this.sensor;
    const least = Math.min(...full);
    if (!rebuild) {
      for (let i = 0; i < rect.width * rect.height; i++) if (cfa[i]! > least) cfa[i] = least;
      return;
    }
    const { width: w, height: h } = rect;
    const near = least * NEAR;
    let some = false;
    for (let i = 0; i < w * h && !some; i++) some = cfa[i]! >= near;
    const map = some ? this.hues() : null;
    if (!map) return;
    const from = cfa.slice(0, w * h);
    const most = Math.max(...full);
    const kinds = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) kinds[y * w + x] = this.sensor.colourAt(rect.x + x, rect.y + y);
    }
    const sum = [0, 0, 0];
    const n = [0, 0, 0];
    const crossed = this.sensor.photo.mosaic?.width === 6 ? 2 : 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const own = kinds[i]!;
        if (from[i]! < full[own]! * NEAR) continue;
        sum[0] = sum[1] = sum[2] = n[0] = n[1] = n[2] = 0;
        for (let j = Math.max(0, y - crossed); j <= Math.min(h - 1, y + crossed); j++) {
          for (let k = Math.max(0, x - crossed); k <= Math.min(w - 1, x + crossed); k++) {
            const c = kinds[j * w + k]!;
            sum[c] = sum[c]! + from[j * w + k]!;
            n[c] = n[c]! + 1;
          }
        }
        cfa[i] = Math.max(from[i]!, this.guess(own, sum, n, rect.x + x, rect.y + y, map, most));
      }
    }
  }

  /** The same for three colours a pixel. */
  colours(rect: Rect, planes: Float32Array[], rebuild: boolean): void {
    const { full } = this.sensor;
    const least = Math.min(...full);
    const map = rebuild ? this.hues() : null;
    if (rebuild && !map) return;
    const most = Math.max(...full);
    const n = [1, 1, 1];
    for (let i = 0; i < rect.width * rect.height; i++) {
      const v = [planes[0]![i]!, planes[1]![i]!, planes[2]![i]!];
      for (let c = 0; c < 3; c++) {
        if (!map) planes[c]![i] = Math.min(v[c]!, least);
        else if (v[c]! >= full[c]! * NEAR) {
          const x = rect.x + (i % rect.width);
          const y = rect.y + Math.floor(i / rect.width);
          planes[c]![i] = Math.max(v[c]!, this.guess(c, v, n, x, y, map, most));
        }
      }
    }
  }

  private guess(
    own: number,
    sum: number[],
    n: number[],
    x: number,
    y: number,
    map: Map2,
    most: number,
  ): number {
    const { full } = this.sensor;
    const red = 2 ** sample(map, map.red, x, y);
    const blue = 2 ** sample(map, map.blue, x, y);
    const hue = [red, 1, blue];
    let level = 0;
    let weight = 0;
    let room = 0;
    for (let c = 0; c < 3; c++) {
      if (c === own || !n[c]) continue;
      const v = sum[c]! / n[c]!;
      // How far this colour is from being full itself: it counts less and less.
      const free = Math.max(0, Math.min(1, (1 - v / full[c]!) / 0.12));
      level += (free * v) / hue[c]!;
      weight += free;
      room = Math.max(room, free);
    }
    const colourful = weight > 0 ? (level / weight) * hue[own]! : 0;
    // Where nothing has room left, the light was white, and brighter than the brightest full colour.
    return colourful * room + most * (1 - room);
  }
}

function sample(map: Map2, of: Float32Array, x: number, y: number): number {
  const { w, h } = map;
  const u = Math.max(0, Math.min(w - 1, x / CELL - 0.5));
  const v = Math.max(0, Math.min(h - 1, y / CELL - 0.5));
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = u - x0;
  const fy = v - y0;
  return (
    (of[y0 * w + x0]! * (1 - fx) + of[y0 * w + x1]! * fx) * (1 - fy) +
    (of[y1 * w + x0]! * (1 - fx) + of[y1 * w + x1]! * fx) * fy
  );
}

/** Fills cells without a hue: means of ever larger squares, taken where the smaller had none. */
function fill(map: Map2): void {
  const { w, h, red, blue, sure } = map;
  if (w * h < 2) return;
  const up: Map2 = {
    w: Math.ceil(w / 2),
    h: Math.ceil(h / 2),
    red: new Float32Array(Math.ceil(w / 2) * Math.ceil(h / 2)),
    blue: new Float32Array(Math.ceil(w / 2) * Math.ceil(h / 2)),
    sure: new Float32Array(Math.ceil(w / 2) * Math.ceil(h / 2)),
  };
  let holes = false;
  for (let y = 0; y < up.h; y++) {
    for (let x = 0; x < up.w; x++) {
      let r = 0;
      let b = 0;
      let s = 0;
      for (const [i, j] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const [px, py] = [x * 2 + i, y * 2 + j];
        if (px >= w || py >= h) continue;
        const k = py * w + px;
        if (!sure[k]) holes = true;
        r += red[k]! * sure[k]!;
        b += blue[k]! * sure[k]!;
        s += sure[k]!;
      }
      const k = y * up.w + x;
      if (s > 0) {
        up.red[k] = r / s;
        up.blue[k] = b / s;
        up.sure[k] = s / 4;
      }
    }
  }
  if (!holes) return;
  fill(up);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (sure[k]) continue;
      const u = Math.min(up.w * 2 - 1, x + 0.5) * (CELL / 2);
      const v = Math.min(up.h * 2 - 1, y + 0.5) * (CELL / 2);
      red[k] = sample(up, up.red, u, v);
      blue[k] = sample(up, up.blue, u, v);
      sure[k] = 1e-6;
    }
  }
}
