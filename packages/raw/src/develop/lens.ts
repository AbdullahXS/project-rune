/** Straight lines, colours that meet and even corners, from what the file says about its lens. */
import type { Radial, RawPhoto, Rect } from "../photo.ts";
import type { Planes } from "./demosaic.ts";

const STEPS = 1024;

function along(r: Radial, d: number): number {
  const { at, by } = r;
  const n = at.length;
  if (d <= at[0]!) return by[0]!;
  for (let i = 1; i < n; i++) {
    if (d <= at[i]!) {
      const f = (d - at[i - 1]!) / (at[i]! - at[i - 1]! || 1);
      return by[i - 1]! * (1 - f) + by[i]! * f;
    }
  }
  return by[n - 1]!;
}

/** Places are pixels of the picture's active part, whole numbers being the middle of a pixel. */
export class Lens {
  /** Whether pixels move. */
  readonly bends: boolean;
  readonly shades: boolean;
  /** Factor of the distance from the middle for red, green, blue, by its square. */
  private readonly bend: Float32Array[] = [];
  private readonly shade: Float32Array;
  private readonly tangent: [number, number][] = [];
  private readonly cx: number;
  private readonly cy: number;
  private readonly reach: number;
  private readonly shadeX: number;
  private readonly shadeY: number;
  private readonly shadeReach: number;
  private zoom = 1;

  constructor(photo: RawPhoto, distortion: boolean, shading: boolean) {
    const { active, lens } = photo;
    const area = lens?.area ?? active;
    const middle = (c: readonly [number, number]) => ({
      x: area.x - active.x + area.width * c[0] - 0.5,
      y: area.y - active.y + area.height * c[1] - 0.5,
    });
    const furthest = (c: readonly [number, number]) =>
      Math.hypot(Math.max(c[0], 1 - c[0]) * area.width, Math.max(c[1], 1 - c[1]) * area.height);
    const half: [number, number] = [0.5, 0.5];
    const { radial, warp, vignette } = lens ?? {};
    const own = { x: (active.width - 1) / 2, y: (active.height - 1) / 2 };
    const ownReach = Math.hypot(active.width, active.height) / 2;
    this.bends = distortion && !!(radial || warp);
    const c = radial || !warp ? own : middle(warp.centre);
    this.cx = c.x;
    this.cy = c.y;
    this.reach = radial || !warp ? ownReach : furthest(warp.centre);
    for (let p = 0; p < 3; p++) {
      const table = new Float32Array(STEPS + 2);
      const w = warp?.planes[Math.min(p, warp.planes.length - 1)];
      for (let i = 0; i < table.length; i++) {
        const r2 = i / STEPS;
        if (radial) table[i] = along(radial[p]!, Math.sqrt(r2));
        else if (w) table[i] = w.k[0] + r2 * (w.k[1] + r2 * (w.k[2] + r2 * w.k[3]));
        else table[i] = 1;
      }
      this.bend.push(table);
      this.tangent.push(!radial && w ? w.t : [0, 0]);
    }
    const round = lens?.shading;
    this.shades = shading && !!(round || vignette);
    const s = round || !vignette ? own : middle(vignette.centre);
    this.shadeX = s.x;
    this.shadeY = s.y;
    this.shadeReach = round || !vignette ? ownReach : furthest(vignette.centre ?? half);
    this.shade = new Float32Array(STEPS + 2);
    for (let i = 0; i < this.shade.length; i++) {
      const r2 = i / STEPS;
      let g = 1;
      if (round) g = along(round, Math.sqrt(r2));
      else if (vignette) {
        const k = vignette.k;
        g = 1 + r2 * (k[0] + r2 * (k[1] + r2 * (k[2] + r2 * (k[3] + r2 * k[4]))));
      }
      this.shade[i] = Math.min(16, Math.max(0.1, g));
    }
    if (this.bends) this.zoom = this.fit(active.width, active.height);
  }

  /** The most of the picture that leaves no empty corner. */
  private fit(w: number, h: number): number {
    const inside = () => {
      for (let i = 0; i <= 32; i++) {
        const [x, y] = [((w - 1) * i) / 32, ((h - 1) * i) / 32];
        for (const [px, py] of [
          [x, 0],
          [x, h - 1],
          [0, y],
          [w - 1, y],
        ] as const) {
          for (let c = 0; c < 3; c++) {
            const [sx, sy] = this.from(px, py, c);
            if (sx < -1 || sy < -1 || sx > w || sy > h) return false;
          }
        }
      }
      return true;
    };
    let lo = 0.6;
    let hi = 1.4;
    for (let i = 0; i < 20; i++) {
      this.zoom = (lo + hi) / 2;
      if (inside()) lo = this.zoom;
      else hi = this.zoom;
    }
    return lo;
  }

  /** Where the light of a colour that belongs at a place really fell. */
  from(x: number, y: number, colour: number): [number, number] {
    const u = ((x - this.cx) * this.zoom) / this.reach;
    const v = ((y - this.cy) * this.zoom) / this.reach;
    const r2 = u * u + v * v;
    const at = Math.min(STEPS, r2 * STEPS);
    const i = Math.floor(at);
    const table = this.bend[colour]!;
    const f = table[i]! + (table[i + 1]! - table[i]!) * (at - i);
    const [t0, t1] = this.tangent[colour]!;
    const du = t0 || t1 ? 2 * t0 * u * v + t1 * (r2 + 2 * u * u) : 0;
    const dv = t0 || t1 ? 2 * t1 * u * v + t0 * (r2 + 2 * v * v) : 0;
    return [this.cx + (u * f + du) * this.reach, this.cy + (v * f + dv) * this.reach];
  }

  /** The part of the picture needed for `rect`, with room for sampling. */
  needs(rect: Rect): Rect {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let j = 0; j <= 4; j++) {
      for (let i = 0; i <= 4; i++) {
        const x = rect.x + ((rect.width - 1) * i) / 4;
        const y = rect.y + ((rect.height - 1) * j) / 4;
        for (let c = 0; c < 3; c++) {
          const [sx, sy] = this.from(x, y, c);
          x0 = Math.min(x0, sx);
          x1 = Math.max(x1, sx);
          y0 = Math.min(y0, sy);
          y1 = Math.max(y1, sy);
        }
      }
    }
    const x = Math.floor(x0) - 4;
    const y = Math.floor(y0) - 4;
    return { x, y, width: Math.ceil(x1) + 5 - x, height: Math.ceil(y1) + 5 - y };
  }

  /** Evens out the corners in place. `scale`: sensor pixels in one pixel here. */
  light(p: Planes, rect: Rect, scale = 1): void {
    if (!this.shades) return;
    for (let y = 0, i = 0; y < rect.height; y++) {
      const v = ((rect.y + y + 0.5) * scale - 0.5 - this.shadeY) / this.shadeReach;
      for (let x = 0; x < rect.width; x++, i++) {
        const u = ((rect.x + x + 0.5) * scale - 0.5 - this.shadeX) / this.shadeReach;
        const at = Math.min(STEPS, (u * u + v * v) * STEPS);
        const k = Math.floor(at);
        const g = this.shade[k]! + (this.shade[k + 1]! - this.shade[k]!) * (at - k);
        p.r[i] = p.r[i]! * g;
        p.g[i] = p.g[i]! * g;
        p.b[i] = p.b[i]! * g;
      }
    }
  }

  /** Moves pixels to where they belong, with a cubic through four by four of them. */
  move(from: Planes, source: Rect, to: Planes, rect: Rect, scale = 1): void {
    const { width: w, height: h } = source;
    const a = [from.r, from.g, from.b];
    const b = [to.r, to.g, to.b];
    for (let c = 0; c < 3; c++) {
      const s = a[c]!;
      const d = b[c]!;
      for (let y = 0, i = 0; y < rect.height; y++) {
        const py = (rect.y + y + 0.5) * scale - 0.5;
        let [ax, ay, dx, dy] = [0, 0, 0, 0];
        // Exactly at every sixteenth pixel, evenly between: the bend is far too slow to tell.
        for (let x = 0; x < rect.width; x++, i++) {
          // Counted from the picture's edge, so that every tile agrees.
          const step = (rect.x + x) & 15;
          if (step === 0 || x === 0) {
            const start = rect.x + x - step;
            const left = this.from((start + 0.5) * scale - 0.5, py, c);
            const right = this.from((start + 16.5) * scale - 0.5, py, c);
            ax = (left[0] + 0.5) / scale - 0.5 - source.x;
            ay = (left[1] + 0.5) / scale - 0.5 - source.y;
            dx = (right[0] - left[0]) / scale / 16;
            dy = (right[1] - left[1]) / scale / 16;
          }
          const sx = ax + step * dx;
          const sy = ay + step * dy;
          const x0 = Math.floor(sx);
          const y0 = Math.floor(sy);
          const fx = sx - x0;
          const fy = sy - y0;
          const u0 = ((-0.5 * fx + 1) * fx - 0.5) * fx;
          const u1 = (1.5 * fx - 2.5) * fx * fx + 1;
          const u2 = ((-1.5 * fx + 2) * fx + 0.5) * fx;
          const u3 = (0.5 * fx - 0.5) * fx * fx;
          const v0 = ((-0.5 * fy + 1) * fy - 0.5) * fy;
          const v1 = (1.5 * fy - 2.5) * fy * fy + 1;
          const v2 = ((-1.5 * fy + 2) * fy + 0.5) * fy;
          const v3 = (0.5 * fy - 0.5) * fy * fy;
          let v: number;
          if (x0 >= 1 && y0 >= 1 && x0 < w - 2 && y0 < h - 2) {
            const k = y0 * w + x0;
            const m = k - w;
            const n = k + w;
            const o = n + w;
            v =
              v0 * (u0 * s[m - 1]! + u1 * s[m]! + u2 * s[m + 1]! + u3 * s[m + 2]!) +
              v1 * (u0 * s[k - 1]! + u1 * s[k]! + u2 * s[k + 1]! + u3 * s[k + 2]!) +
              v2 * (u0 * s[n - 1]! + u1 * s[n]! + u2 * s[n + 1]! + u3 * s[n + 2]!) +
              v3 * (u0 * s[o - 1]! + u1 * s[o]! + u2 * s[o + 1]! + u3 * s[o + 2]!);
          } else {
            const near = (q: number, size: number) => (q < 0 ? 0 : q >= size ? size - 1 : q);
            v = 0;
            [v0, v1, v2, v3].forEach((q, j) => {
              const row = near(y0 - 1 + j, h) * w;
              v +=
                q *
                (u0 * s[row + near(x0 - 1, w)]! +
                  u1 * s[row + near(x0, w)]! +
                  u2 * s[row + near(x0 + 1, w)]! +
                  u3 * s[row + near(x0 + 2, w)]!);
            });
          }
          d[i] = v > 0 ? v : 0;
        }
      }
    }
  }
}
