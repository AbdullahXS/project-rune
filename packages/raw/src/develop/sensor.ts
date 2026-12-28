/**
 * The sensor's numbers as light: black taken off, uneven light evened out, colours balanced as the
 * camera chose, 1 where green is full. Read in pieces; nothing larger than a tile is made.
 */
import type { GainMap, RawPhoto, Rect } from "../photo.ts";
import type { Triple } from "./colour.ts";
import type { Planes } from "./demosaic.ts";
import { Highlights } from "./highlights.ts";

/**
 * The value at which this sensor is really full. Files often state more than ever comes, and then
 * white would turn pink. A full sensor shows as many pixels at the very same highest value.
 */
export function fullAt(photo: RawPhoto): number {
  const { samples, active, width, planes, white } = photo;
  const counts = new Uint32Array(65536);
  let n = 0;
  for (let y = active.y; y < active.y + active.height; y += 3) {
    const end = (y * width + active.x + active.width) * planes;
    for (let i = (y * width + active.x) * planes; i < end; i++) {
      counts[samples[i]!]!++;
      n++;
    }
  }
  const above = (from: number, to: number) => {
    let sum = 0;
    for (let v = Math.max(0, Math.floor(from)); v < Math.min(65536, to); v++) sum += counts[v]!;
    return sum;
  };
  if (above(white * 0.995, 65536) > n * 1e-5) return white;
  let top = 65535;
  while (top > 0 && !counts[top]) top--;
  // Skips single broken pixels.
  let seen = 0;
  while (top > 0 && seen < n * 2e-6) seen += counts[top--]!;
  if (top < white * 0.6) return white;
  const plateau = above(top * 0.99, 65536);
  return plateau > n * 1e-4 && plateau > 6 * above(top * 0.97, top * 0.99) ? top * 0.995 : white;
}

/** Without a balance from the camera: what makes the whole picture grey on average. */
function greyWorld(photo: RawPhoto, full: number): Triple {
  const sums = [0, 0, 0];
  const n = [0, 0, 0];
  const { active, width, planes, mosaic, samples, black } = photo;
  for (let y = active.y; y < active.y + active.height; y += 5) {
    for (let x = active.x; x < active.x + active.width; x++) {
      for (let p = 0; p < planes; p++) {
        const v = samples[(y * width + x) * planes + p]!;
        if (v > full * 0.9) continue;
        const c = mosaic
          ? mosaic.colours[(y % mosaic.height) * mosaic.width + (x % mosaic.width)]!
          : planes === 3
            ? p
            : 1;
        sums[c] = sums[c]! + v - black.values[0]!;
        n[c] = n[c]! + 1;
      }
    }
  }
  const [r, g, b] = sums.map((s, c) => (n[c] ? s / n[c]! : 0)) as Triple;
  const ratio = (v: number) => (v > 0 && g > 0 ? Math.min(6, Math.max(0.3, g / v)) : 1);
  return [ratio(r), 1, ratio(b)];
}

export class Sensor {
  readonly photo: RawPhoto;
  readonly balance: Triple;
  /** The value of a full pixel of each colour. */
  readonly full: Triple;
  readonly highlights: Highlights;
  /** The stored number of a full pixel. */
  readonly top: number;
  /** One entry per place of a pattern of 12 by 12, a multiple of every pattern in use. */
  private readonly dark = new Float32Array(144);
  private readonly gain = new Float32Array(144);
  private readonly kind = new Uint8Array(144);

  /** `like`: take balance and full value from there. */
  constructor(photo: RawPhoto, like?: Sensor) {
    this.photo = photo;
    const white = like?.top ?? fullAt(photo);
    this.top = white;
    this.balance = like?.balance ?? photo.colour.balance ?? greyWorld(photo, white);
    const { black, mosaic } = photo;
    const mean = black.values.reduce((a, v) => a + v, 0) / black.values.length;
    this.full = [...this.balance];
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        const i = y * 12 + x;
        const b = black.values[(y % black.height) * black.width + (x % black.width)]!;
        const c = mosaic
          ? mosaic.colours[(y % mosaic.height) * mosaic.width + (x % mosaic.width)]!
          : 1;
        this.kind[i] = c;
        this.dark[i] = b;
        this.gain[i] = this.balance[c]! / (white - mean);
      }
    }
    this.highlights = new Highlights(this);
  }
  /** 0 red, 1 green, 2 blue at a place on the sensor. */
  colourAt(x: number, y: number): number {
    return this.kind[(((y % 12) + 12) % 12) * 12 + (((x % 12) + 12) % 12)]!;
  }

  /**
   * One value a pixel for a part of the sensor, which may reach over its edge: there the picture is
   * mirrored, so that the pattern goes on. `even`: with the file's gain maps.
   */
  mosaic(rect: Rect, out: Float32Array, even = true): void {
    const { samples, width, height, mosaic } = this.photo;
    const period = mosaic?.width ?? 1;
    const xs = new Int32Array(rect.width);
    for (let i = 0; i < rect.width; i++) xs[i] = mirrored(rect.x + i, width, period);
    for (let j = 0; j < rect.height; j++) {
      const y = mirrored(rect.y + j, height, period);
      const row = y * width;
      const cell = (y % 12) * 12;
      const to = j * rect.width;
      for (let i = 0; i < rect.width; i++) {
        const x = xs[i]!;
        const k = cell + (x % 12);
        out[to + i] = (samples[row + x]! - this.dark[k]!) * this.gain[k]!;
      }
    }
    if (even) {
      const area = this.photo.lens?.area ?? { x: 0, y: 0, width, height };
      for (const map of this.photo.lens?.gainMaps ?? []) spread(map, area, rect, out);
    }
  }

  /** The same for files that hold three colours a pixel. */
  colours(rect: Rect, out: Planes): void {
    const { samples, width, height, black } = this.photo;
    const three = black.values.length >= 3;
    [out.r, out.g, out.b].forEach((plane, c) => {
      const dark = black.values[three ? c : 0]!;
      const gain = this.gain[0]! * (this.balance[c]! / this.balance[1]);
      for (let j = 0; j < rect.height; j++) {
        const row = clamp(rect.y + j, height) * width;
        for (let i = 0; i < rect.width; i++) {
          plane[j * rect.width + i] =
            (samples[(row + clamp(rect.x + i, width)) * 3 + c]! - dark) * gain;
        }
      }
    });
  }
}

const clamp = (v: number, size: number) => (v < 0 ? 0 : v >= size ? size - 1 : v);
/** Beyond the edge, the nearest pixel at the same place of the pattern. */
function mirrored(v: number, size: number, period: number): number {
  if (v >= 0 && v < size) return v;
  if (v < 0) return ((v % period) + period) % period;
  const last = size - period;
  return last + ((((v - last) % period) + period) % period);
}

function spread(m: GainMap, area: Rect, rect: Rect, out: Float32Array): void {
  // A map for one place of the pattern is told by its first row and column and a pitch of two.
  const at = (v: number, origin: number, step: number, size: number, points: number) => {
    const p = step > 0 ? (v / size - origin) / step : 0;
    return Math.max(0, Math.min(points - 1, p));
  };
  for (let j = 0; j < rect.height; j++) {
    const y = rect.y + j - area.y;
    if (y < m.top || y >= m.bottom || (y - m.top) % m.rowPitch) continue;
    const v = at(y + 0.5, m.originV, m.stepV, area.height, m.rows);
    const v0 = Math.min(m.rows - 1, Math.floor(v));
    const v1 = Math.min(m.rows - 1, v0 + 1);
    const fv = v - v0;
    for (let i = 0; i < rect.width; i++) {
      const x = rect.x + i - area.x;
      if (x < m.left || x >= m.right || (x - m.left) % m.colPitch) continue;
      const h = at(x + 0.5, m.originH, m.stepH, area.width, m.cols);
      const h0 = Math.min(m.cols - 1, Math.floor(h));
      const h1 = Math.min(m.cols - 1, h0 + 1);
      const fh = h - h0;
      const g = (r: number, c: number) => m.gains[(r * m.cols + c) * m.mapPlanes]!;
      const k = j * rect.width + i;
      out[k] =
        out[k]! *
        ((g(v0, h0) * (1 - fh) + g(v0, h1) * fh) * (1 - fv) +
          (g(v1, h0) * (1 - fh) + g(v1, h1) * fh) * fv);
    }
  }
}
