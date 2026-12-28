/**
 * How the camera moved from one picture to the next: place, turn and size.
 *
 * Matching whole pictures (phase correlation) is pulled along by anything large that moves in front.
 * Finding and describing features and matching them all to all is made for pictures far apart and
 * costs far more than neighbouring frames need. So: one well textured point in each cell of a grid,
 * followed with a pyramid of small windows (Lucas–Kanade, inverse compositional, brightness taken
 * out) from a shift found on the smallest pictures; points that do not lead back where they came
 * from are dropped; a consensus of random pairs finds the movement most of the picture agrees on,
 * and a reweighted fit to those makes it exact. The draws are from a fixed sequence, so the same
 * footage always gives the same result.
 */
import { type Grey, halve } from "./track.ts";

export interface Movement {
  /** Where the middle of the picture went, in pixels. */
  x: number;
  y: number;
  /** Radians. */
  angle: number;
  /** Natural logarithm of the growth. */
  scale: number;
  /** Points that agree, against all that were followed; 0 when nothing could be made out. */
  trust: number;
}

export const NO_MOVEMENT: Movement = { x: 0, y: 0, angle: 0, scale: 0, trust: 0 };

const RADIUS = 7;
const SIDE = RADIUS * 2 + 1;
const COUNT = SIDE * SIDE;
const COLUMNS = 16;
const ROWS = 10;
/** Pixels a point may miss the common movement and still belong to it. */
const CLOSE = 0.6;
const DRAWS = 200;

interface Level extends Grey {
  gx: Float32Array;
  gy: Float32Array;
}

function slopes(grey: Grey): Level {
  const { data, width, height } = grey;
  const gx = new Float32Array(data.length);
  const gy = new Float32Array(data.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
      // Scharr: turns with the picture far better than a plain difference.
      const d = (a: number) => data[a] as number;
      gx[i] =
        (3 * (d(i - width + 1) - d(i - width - 1) + d(i + width + 1) - d(i + width - 1)) +
          10 * (d(i + 1) - d(i - 1))) /
        32;
      gy[i] =
        (3 * (d(i + width - 1) - d(i - width - 1) + d(i + width + 1) - d(i - width + 1)) +
          10 * (d(i + width) - d(i - width))) /
        32;
    }
  }
  return { data, width, height, gx, gy };
}

function pyramid(grey: Grey): Level[] {
  const out = [slopes(grey)];
  let at = grey;
  while (out.length < 5 && Math.min(at.width, at.height) >= 2 * (SIDE + 8)) {
    at = halve(at);
    out.push(slopes(at));
  }
  return out;
}

/** In each cell the place that holds best in both directions, if it holds at all. */
function points({ gx, gy, width, height }: Level): [number, number][] {
  const out: [number, number][] = [];
  const edge = RADIUS + 2;
  const [w, h] = [(width - edge * 2) / COLUMNS, (height - edge * 2) / ROWS];
  if (w <= 0 || h <= 0) return out;
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      let best = 2e-5;
      let found: [number, number] | null = null;
      for (let y = Math.floor(edge + row * h); y < edge + (row + 1) * h; y += 3) {
        for (let x = Math.floor(edge + column * w); x < edge + (column + 1) * w; x += 3) {
          let [xx, xy, yy] = [0, 0, 0];
          for (let v = -3; v <= 3; v++) {
            for (let u = -3; u <= 3; u++) {
              const i = (y + v) * width + x + u;
              const [a, b] = [gx[i] as number, gy[i] as number];
              xx += a * a;
              xy += a * b;
              yy += b * b;
            }
          }
          // The smaller eigenvalue: how well the worst direction is held.
          const least = (xx + yy - Math.hypot(xx - yy, 2 * xy)) / 98;
          if (least > best) [best, found] = [least, [x, y]];
        }
      }
      if (found) out.push(found);
    }
  }
  return out;
}

/** The window around a place, read between the pixels. */
function window(
  data: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Float32Array,
) {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - ix, y - iy];
  const [a, b, c, d] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  const inside =
    ix >= RADIUS && iy >= RADIUS && ix + RADIUS + 1 < width && iy + RADIUS + 1 < height;
  for (let v = -RADIUS, i = 0; v <= RADIUS; v++) {
    if (inside) {
      let p = (iy + v) * width + ix - RADIUS;
      for (let u = 0; u < SIDE; u++, i++, p++) {
        out[i] =
          a * (data[p] as number) +
          b * (data[p + 1] as number) +
          c * (data[p + width] as number) +
          d * (data[p + width + 1] as number);
      }
    } else {
      const [top, low] = [iy + v, iy + v + 1].map(
        (r) => Math.min(height - 1, Math.max(0, r)) * width,
      ) as [number, number];
      for (let u = -RADIUS; u <= RADIUS; u++, i++) {
        const [l, r] = [ix + u, ix + u + 1].map((q) => Math.min(width - 1, Math.max(0, q))) as [
          number,
          number,
        ];
        out[i] =
          a * (data[top + l] as number) +
          b * (data[top + r] as number) +
          c * (data[low + l] as number) +
          d * (data[low + r] as number);
      }
    }
  }
}

const template = new Float32Array(COUNT);
const slopeX = new Float32Array(COUNT);
const slopeY = new Float32Array(COUNT);
const seen = new Float32Array(COUNT);

/** Where the point of `from` lies in `to`, starting from a guessed shift. Null when nothing holds. */
function follow(from: Level[], to: Level[], x: number, y: number, guess: [number, number]) {
  let top = from.length - 1;
  let [dx, dy] = [guess[0] / 2 ** top, guess[1] / 2 ** top];
  for (; top >= 0; top--) {
    const [a, b] = [from[top] as Level, to[top] as Level];
    // Halving moves the middle of a pixel.
    const [px, py] = [(x + 0.5) / 2 ** top - 0.5, (y + 0.5) / 2 ** top - 0.5];
    window(a.data, a.width, a.height, px, py, template);
    window(a.gx, a.width, a.height, px, py, slopeX);
    window(a.gy, a.width, a.height, px, py, slopeY);
    let [xx, xy, yy, mx, my, mean] = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < COUNT; i++) {
      mx += slopeX[i] as number;
      my += slopeY[i] as number;
      mean += template[i] as number;
    }
    [mx, my, mean] = [mx / COUNT, my / COUNT, mean / COUNT];
    for (let i = 0; i < COUNT; i++) {
      const [u, v] = [(slopeX[i] as number) - mx, (slopeY[i] as number) - my];
      slopeX[i] = u;
      slopeY[i] = v;
      xx += u * u;
      xy += u * v;
      yy += v * v;
    }
    const det = xx * yy - xy * xy;
    if (det > 1e-10) {
      for (let round = 0; round < 12; round++) {
        window(b.data, b.width, b.height, px + dx, py + dy, seen);
        let other = 0;
        for (let i = 0; i < COUNT; i++) other += seen[i] as number;
        other /= COUNT;
        let [ex, ey] = [0, 0];
        for (let i = 0; i < COUNT; i++) {
          const error = (seen[i] as number) - other - ((template[i] as number) - mean);
          ex += (slopeX[i] as number) * error;
          ey += (slopeY[i] as number) * error;
        }
        const [sx, sy] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det];
        dx -= sx;
        dy -= sy;
        if (sx * sx + sy * sy < 1e-4) break;
      }
    } else if (top === 0) return null;
    if (top > 0) [dx, dy] = [dx * 2, dy * 2];
  }
  return [dx, dy] as [number, number];
}

/** The shift that makes the smallest pictures most alike, in pixels of the largest. */
function roughShift(from: Level[], to: Level[]): [number, number] {
  const level = from.length - 1;
  const [a, b] = [from[level] as Level, to[level] as Level];
  const { width, height } = a;
  const [rx, ry] = [Math.ceil(width / 5), Math.ceil(height / 5)];
  let best = Number.POSITIVE_INFINITY;
  let at: [number, number] = [0, 0];
  for (let sy = -ry; sy <= ry; sy++) {
    for (let sx = -rx; sx <= rx; sx++) {
      let [sum, squares, n] = [0, 0, 0];
      for (let y = Math.max(0, -sy); y < Math.min(height, height - sy); y += 2) {
        for (let x = Math.max(0, -sx); x < Math.min(width, width - sx); x += 2) {
          const d =
            (b.data[(y + sy) * width + x + sx] as number) - (a.data[y * width + x] as number);
          sum += d;
          squares += d * d;
          n++;
        }
      }
      // Of two alike, the smaller movement: fences, windows, tiles.
      const far = 1 + 0.15 * ((sx / rx) ** 2 + (sy / ry) ** 2);
      const score = n ? (squares / n - (sum / n) ** 2 + 1e-6) * far : best;
      if (score < best) [best, at] = [score, [sx * 2 ** level, sy * 2 ** level]];
    }
  }
  return at;
}

type Pair = readonly [px: number, py: number, qx: number, qy: number];

/** q = [a −b; b a]·p + t by weighted least squares. */
function fit(pairs: readonly Pair[], weights: ArrayLike<number>) {
  let [n, px, py, qx, qy] = [0, 0, 0, 0, 0];
  for (let i = 0; i < pairs.length; i++) {
    const [w, p] = [weights[i] as number, pairs[i] as Pair];
    n += w;
    px += w * p[0];
    py += w * p[1];
    qx += w * p[2];
    qy += w * p[3];
  }
  if (!(n > 0)) return null;
  [px, py, qx, qy] = [px / n, py / n, qx / n, qy / n];
  let [dot, cross, size] = [0, 0, 0];
  for (let i = 0; i < pairs.length; i++) {
    const [w, p] = [weights[i] as number, pairs[i] as Pair];
    const [u, v, s, t] = [p[0] - px, p[1] - py, p[2] - qx, p[3] - qy];
    dot += w * (u * s + v * t);
    cross += w * (u * t - v * s);
    size += w * (u * u + v * v);
  }
  if (!(size > 1e-6)) return null;
  const [a, b] = [dot / size, cross / size];
  return { a, b, x: qx - (a * px - b * py), y: qy - (b * px + a * py) };
}

type Model = NonNullable<ReturnType<typeof fit>>;

const miss = (m: Model, [px, py, qx, qy]: Pair) =>
  Math.hypot(m.a * px - m.b * py + m.x - qx, m.b * px + m.a * py + m.y - qy);

/** The movement most pairs agree on. */
export function consensus(pairs: readonly Pair[]): Movement {
  if (pairs.length < 6) return NO_MOVEMENT;
  let state = 0x2545f491;
  const draw = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % pairs.length;
  };
  const weights = new Float64Array(pairs.length);
  let best: Model | null = null;
  let score = Number.POSITIVE_INFINITY;
  for (let i = 0; i < DRAWS; i++) {
    const [j, k] = [draw(), draw()];
    if (j === k) continue;
    const model = fit([pairs[j] as Pair, pairs[k] as Pair], [1, 1]);
    if (!model || Math.abs(Math.hypot(model.a, model.b) - 1) > 0.25) continue;
    let sum = 0;
    for (const pair of pairs) sum += Math.min(miss(model, pair) ** 2, (CLOSE * 2) ** 2);
    if (sum < score) [best, score] = [model, sum];
  }
  if (!best) return NO_MOVEMENT;
  let model: Model = best;
  let agree = 0;
  for (let round = 0; round < 8; round++) {
    // Tukey: the further off, the less a say, and none at all beyond the limit.
    const limit = round < 3 ? CLOSE * 3 : CLOSE * 1.5;
    agree = 0;
    for (let i = 0; i < pairs.length; i++) {
      const off = miss(model, pairs[i] as Pair) / limit;
      weights[i] = off < 1 ? (1 - off * off) ** 2 : 0;
      if (off < 1) agree++;
    }
    model = fit(pairs, weights) ?? model;
  }
  if (agree < 6) return NO_MOVEMENT;
  return {
    x: model.x,
    y: model.y,
    angle: Math.atan2(model.b, model.a),
    scale: Math.log(Math.hypot(model.a, model.b)),
    trust: agree / pairs.length,
  };
}

/** Takes one picture after the other and says how the camera moved since the one before. */
export class CameraTracker {
  private before: Level[] | null = null;
  private last: [number, number] = [0, 0];

  next(grey: Grey): Movement {
    const now = pyramid(grey);
    const before = this.before;
    this.before = now;
    if (!before) return NO_MOVEMENT;
    const [cx, cy] = [(grey.width - 1) / 2, (grey.height - 1) / 2];
    const found = points(before[0] as Level);
    const attempt = (guess: [number, number]) => {
      const pairs: Pair[] = [];
      for (const [x, y] of found) {
        const there = follow(before, now, x, y, guess);
        if (!there) continue;
        const [qx, qy] = [x + there[0], y + there[1]];
        if (qx < 0 || qy < 0 || qx >= grey.width || qy >= grey.height) continue;
        const back = follow(now, before, qx, qy, [-there[0], -there[1]]);
        if (!back || Math.hypot(qx + back[0] - x, qy + back[1] - y) > 0.4) continue;
        pairs.push([x - cx, y - cy, qx - cx, qy - cy]);
      }
      return consensus(pairs);
    };
    // A steady movement is its own best guess; the search over the whole picture is for the rest.
    let moved = attempt(this.last);
    if (moved.trust < 0.6) {
      const again = attempt(roughShift(before, now));
      if (again.trust > moved.trust) moved = again;
    }
    this.last = moved.trust ? [moved.x, moved.y] : [0, 0];
    return moved;
  }
}
