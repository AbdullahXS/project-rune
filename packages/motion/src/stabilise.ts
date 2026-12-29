/**
 * Holds shaking footage still: from the camera's movement to the matrix that takes the shake out
 * of one picture.
 *
 * A moving average lags behind a pan, and pulls in at both ends. Here the smooth path is the one
 * that is closest to the camera's own while bending as little as possible (Whittaker–Henderson),
 * and the price of a bend is lowered where the camera plainly meant it (reweighted a few times), so
 * that a still shot stays still and a pan begins when it began. Banded equations solve it in one
 * pass over the footage.
 */
import { type CameraPath, type Stabilise, unpackCameraPath } from "@rune/document";
import type { Matrix } from "./matrix.ts";

/** A bend this sharp per step (pixels, radians, size) is taken as meant. */
const MEANT = [0.08, 0.0002, 0.0002] as const;
const ROUNDS = 6;

/**
 * The path that minimises Σ(s − c)² + stiffness · Σ(wᵢ·Δ²s² + Δ³s²), with wᵢ smaller where s
 * already bends sharply. `period` is the number of entries whose wiggle is halved.
 */
export function smoothPath(path: ArrayLike<number>, period: number, meant: number): Float64Array {
  const n = path.length;
  const out = Float64Array.from(path);
  if (n < 4) return out;
  const w = Math.max(period, 2) / (2 * Math.PI);
  const [second, third] = [w ** 4, w ** 6 * 0.15];
  const weights = new Float64Array(n).fill(1);
  // Lower half of a symmetric matrix with three bands under the diagonal.
  const band = new Float64Array(n * 4);
  const solve = () => {
    band.fill(0);
    const add = (at: number, stencil: readonly number[], weight: number) => {
      for (let r = 0; r < stencil.length; r++) {
        for (let c = 0; c <= r; c++) {
          band[(at + r) * 4 + (r - c)]! += weight * (stencil[r] as number) * (stencil[c] as number);
        }
      }
    };
    for (let i = 0; i < n; i++) band[i * 4] = 1;
    for (let i = 0; i + 2 < n; i++) add(i, [1, -2, 1], second * (weights[i] as number));
    for (let i = 0; i + 3 < n; i++) add(i, [-1, 3, -3, 1], third);
    // Cholesky, then forwards and back.
    for (let i = 0; i < n; i++) {
      for (let d = Math.min(3, i); d >= 0; d--) {
        const j = i - d;
        let sum = band[i * 4 + d] as number;
        for (let k = Math.max(0, i - 3); k < j; k++) {
          sum -= (band[i * 4 + (i - k)] as number) * (band[j * 4 + (j - k)] as number);
        }
        band[i * 4 + d] = d === 0 ? Math.sqrt(sum) : sum / (band[j * 4] as number);
      }
    }
    for (let i = 0; i < n; i++) {
      let sum = path[i] as number;
      for (let d = 1; d <= Math.min(3, i); d++) {
        sum -= (band[i * 4 + d] as number) * (out[i - d] as number);
      }
      out[i] = sum / (band[i * 4] as number);
    }
    for (let i = n - 1; i >= 0; i--) {
      let sum = out[i] as number;
      for (let d = 1; d <= Math.min(3, n - 1 - i); d++) {
        sum -= (band[(i + d) * 4 + d] as number) * (out[i + d] as number);
      }
      out[i] = sum / (band[i * 4] as number);
    }
  };
  for (let round = 0; round < ROUNDS; round++) {
    solve();
    for (let i = 0; i + 2 < n; i++) {
      const bend = (out[i] as number) - 2 * (out[i + 1] as number) + (out[i + 2] as number);
      weights[i] = 1 / Math.sqrt(1 + (bend / meant) ** 2);
    }
  }
  return out;
}

/** How one entry is moved back: along x and y in pixels, turned in radians, sized by e^scale. */
interface Fix {
  x: number;
  y: number;
  angle: number;
  scale: number;
}

/**
 * The least enlargement about the middle at which a picture of `width` × `height`, moved by `f`
 * times `share`, still covers its own frame.
 */
export function coverZoom(f: Fix, width: number, height: number, share = 1): number {
  const size = Math.exp(f.scale * share);
  const cos = Math.cos(f.angle * share);
  const sin = Math.sin(f.angle * share);
  // Back through the movement: p = R⁻¹(q / zoom − d) / size must lie inside the picture.
  const bx = (cos * f.x + sin * f.y) * share;
  const by = (cos * f.y - sin * f.x) * share;
  let most = 1;
  for (const [qx, qy] of [
    [width / 2, height / 2],
    [width / 2, -height / 2],
  ] as const) {
    const ax = cos * qx + sin * qy;
    const ay = cos * qy - sin * qx;
    for (const [a, b, half] of [
      [ax, bx, width / 2],
      [ay, by, height / 2],
    ] as const) {
      // |a·k − b| ≤ size·half for both corners ±q, with k = 1 / zoom.
      const k = Math.max(0, size * half - Math.abs(b)) / Math.abs(a || 1e-9);
      most = Math.max(most, 1 / Math.max(k, 1e-3));
    }
  }
  return most;
}

export interface Correction {
  fixes: Fix[];
  /** One enlargement for the whole clip, so that the picture does not breathe. */
  zoom: number;
}

/** The smallest of each entry's neighbours, then their average: smooth, and never above itself. */
function easeDown(v: Float64Array, reach: number): Float64Array {
  const n = v.length;
  const low = Float64Array.from(v, (_, i) => {
    let m = 1;
    for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach); k++) {
      m = Math.min(m, v[k] as number);
    }
    return m;
  });
  return Float64Array.from(v, (_, i) => {
    let sum = 0;
    for (let k = i - reach; k <= i + reach; k++)
      sum += low[Math.min(n - 1, Math.max(0, k))] as number;
    return sum / (reach * 2 + 1);
  });
}

/** What is taken back of a camera path. Every clip with the same values shares the work. */
export type Settings = Pick<Stabilise, "strength" | "smoothness" | "zoom">;

const made = new WeakMap<CameraPath, Map<string, Correction>>();
/** Settings remembered for each path: more than are ever on screen at once. */
const KEPT = 32;

/** What every entry of a path needs, worked out once for each setting. */
export function correction(
  s: Settings,
  camera: CameraPath,
  width: number,
  height: number,
): Correction {
  const key = [s.strength, s.smoothness, s.zoom, width, height].join();
  let all = made.get(camera);
  if (!all) {
    all = new Map();
    made.set(camera, all);
  }
  const known = all.get(key);
  if (known) {
    // The one used last goes last.
    all.delete(key);
    all.set(key, known);
    return known;
  }
  const moved = unpackCameraPath(camera);
  const period = s.smoothness / moved.step;
  const [x, y, angle, scale] = (
    [
      [moved.x, MEANT[0]],
      [moved.y, MEANT[0]],
      [moved.angle, MEANT[1]],
      [moved.scale, MEANT[2]],
    ] as const
  ).map(([path, meant]) => {
    const smooth = smoothPath(path, period, meant);
    return Float64Array.from(path, (v, i) => ((smooth[i] as number) - v) * s.strength);
  }) as [Float64Array, Float64Array, Float64Array, Float64Array];
  const fixes: Fix[] = Array.from(x, (v, i) => ({
    x: v,
    y: y[i] as number,
    angle: angle[i] as number,
    scale: scale[i] as number,
  }));
  // Where hiding the edges would take more than allowed, less of the movement is taken back.
  const share = Float64Array.from(fixes, (f) => {
    if (coverZoom(f, width, height) <= s.zoom) return 1;
    let [low, high] = [0, 1];
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2;
      if (coverZoom(f, width, height, mid) <= s.zoom) low = mid;
      else high = mid;
    }
    return low;
  });
  const eased = share.some((v) => v < 1) ? easeDown(share, Math.ceil(period / 4)) : share;
  let zoom = 1;
  for (const [i, f] of fixes.entries()) {
    const k = eased[i] as number;
    if (k < 1) Object.assign(f, { x: f.x * k, y: f.y * k, angle: f.angle * k, scale: f.scale * k });
    zoom = Math.max(zoom, coverZoom(f, width, height));
  }
  const out = { fixes, zoom };
  all.set(key, out);
  if (all.size > KEPT) all.delete(all.keys().next().value as string);
  return out;
}

/**
 * The movement of the picture that begins at a second of its file, in pixels from its middle.
 * Whatever the second, the moved picture covers its frame.
 */
export function stabiliseMatrix(
  s: Settings,
  camera: CameraPath,
  width: number,
  height: number,
  begins: number,
): Matrix {
  const { fixes, zoom } = correction(s, camera, width, height);
  // Each entry belongs to one picture of the file, so none is mixed with the next.
  const at = Math.round((begins - camera.from) / camera.step);
  const fix = fixes[Math.min(fixes.length - 1, Math.max(0, at))] as Fix;
  const k = zoom;
  const size = Math.exp(fix.scale) * k;
  const cos = Math.cos(fix.angle) * size;
  const sin = Math.sin(fix.angle) * size;
  return [cos, sin, -sin, cos, fix.x * k, fix.y * k];
}

/**
 * Holds footage still. Files keep no exact rate, so only who has the picture knows when it begins:
 * the matrix is asked for then.
 */
export interface Steady {
  /** The same for the same settings of the same file. */
  key: string;
  at(begins: number): Matrix;
}

export const steadyOf = (
  s: Stabilise,
  camera: CameraPath,
  width: number,
  height: number,
): Steady => ({
  key: [s.strength, s.smoothness, s.zoom, s.path].join(),
  at: (begins) => stabiliseMatrix(s, camera, width, height, begins),
});
