/** Spheres around what a scene holds, for fitting shadow maps and the camera's depth range. */
import type { Matrix4 } from "@rune/motion";

export type V3 = [number, number, number];
export interface Ball {
  center: V3;
  radius: number;
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3, fallback: V3 = [0, 0, 1]): V3 => {
  const size = length(a);
  return size > 1e-9 ? scale(a, 1 / size) : fallback;
};
export const column = (m: Matrix4, c: number): V3 => [m[c * 4]!, m[c * 4 + 1]!, m[c * 4 + 2]!];

/** A sphere placed by a matrix, grown by its largest stretch. */
export function placeBall(ball: Ball, m: ArrayLike<number>, at = 0): Ball {
  const [x, y, z] = ball.center;
  const value = (i: number) => m[at + i] as number;
  const stretch = Math.max(
    Math.hypot(value(0), value(1), value(2)),
    Math.hypot(value(4), value(5), value(6)),
    Math.hypot(value(8), value(9), value(10)),
  );
  return {
    center: [
      value(0) * x + value(4) * y + value(8) * z + value(12),
      value(1) * x + value(5) * y + value(9) * z + value(13),
      value(2) * x + value(6) * y + value(10) * z + value(14),
    ],
    radius: ball.radius * stretch,
  };
}

/** The sphere around the box around many spheres. */
export class Bounds {
  private low: V3 = [Infinity, Infinity, Infinity];
  private high: V3 = [-Infinity, -Infinity, -Infinity];

  include({ center, radius }: Ball) {
    for (let i = 0; i < 3; i++) {
      this.low[i] = Math.min(this.low[i]!, center[i]! - radius);
      this.high[i] = Math.max(this.high[i]!, center[i]! + radius);
    }
  }

  get ball(): Ball | null {
    if (!(this.high[0] >= this.low[0])) return null;
    const center = scale(add(this.low, this.high), 0.5);
    return { center, radius: Math.max(1e-3, length(sub(this.high, this.low)) / 2) };
  }
}
