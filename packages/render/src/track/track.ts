/**
 * Follows one point through pictures.
 *
 * Three known ways were weighed. Following the light from each picture to the next (Lucas–Kanade)
 * is exact to a fraction of a pixel, but every small mistake stays and adds up, and a jump further
 * than its reach loses the point. Comparing a piece of the first picture everywhere (normalised
 * correlation) never drifts and finds jumps, but only in whole pixels and only while the piece
 * neither turns nor grows. So both are used, each for what it does well: correlation on smaller
 * pictures finds the neighbourhood, and an inverse compositional fit (Baker and Matthews) of place,
 * size, turn, contrast and brightness makes it exact. The fit is made against the first piece
 * whenever that still matches, which takes out drift (Matthews, Ishikawa and Baker), and against a
 * newer one only while it does not. Behind something in front the point is waited for.
 */

export interface Grey {
  data: Float32Array;
  width: number;
  height: number;
}

export interface TrackOptions {
  /** Half the side of the piece that is followed, in pixels. */
  radius?: number;
  /** How far from the expected place it is looked for, in pixels. */
  search?: number;
  /** Pictures it may stay out of sight. */
  patience?: number;
}

export interface Tracked {
  x: number;
  y: number;
  /** Against the first picture. */
  scale: number;
  /** Degrees against the first picture. */
  rotation: number;
  /** How well it matches, up to 1. */
  match: number;
  /** False while it is out of sight; the place is then a guess. */
  seen: boolean;
}

/** `[a, -b; b, a]` and a place: size and turn in one, against the first picture. */
interface Pose {
  a: number;
  b: number;
  x: number;
  y: number;
}

interface Piece {
  /** Mean 0, length 1. */
  norm: Float32Array;
  /** How the values change with a, b, x and y, without what brightness and contrast explain. */
  steep: Float32Array;
  /** The inverse of their products. */
  inverse: Float64Array;
}

/** Below this the point counts as out of sight; coming back asks for more. */
const SEEN = 0.6;
const FOUND = 0.78;
/** From here on the first piece is trusted over a newer one. */
const TRUST = 0.8;
/** A newer piece is cut when the last one matches worse than this. */
const RENEW = 0.88;
const SETTLED = 0.75;
/** A piece is judged in this many parts each way; one may differ this much more than all do. */
const PARTS = 4;
const UNEVEN = 2.5;
/** Values that differ less than this (of 1) are not something to follow. */
const FLAT = 0.004;

const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);

/** The picture at half its size. */
export function halve({ data, width, height }: Grey): Grey {
  const w = Math.max(1, width >> 1);
  const h = Math.max(1, height >> 1);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.min(height - 1, y * 2) * width;
    const below = Math.min(height - 1, y * 2 + 1) * width;
    for (let x = 0; x < w; x++) {
      const p = Math.min(width - 1, x * 2);
      const q = Math.min(width - 1, x * 2 + 1);
      out[y * w + x] =
        ((data[row + p] as number) +
          (data[row + q] as number) +
          (data[below + p] as number) +
          (data[below + q] as number)) /
        4;
    }
  }
  return { data: out, width: w, height: h };
}

function sample({ data, width, height }: Grey, x: number, y: number): number {
  const px = clamp(x, 0, width - 1.001);
  const py = clamp(y, 0, height - 1.001);
  const [ix, iy] = [Math.floor(px), Math.floor(py)];
  const [fx, fy] = [px - ix, py - iy];
  const at = iy * width + ix;
  const top = (data[at] as number) * (1 - fx) + (data[at + 1] as number) * fx;
  const low = (data[at + width] as number) * (1 - fx) + (data[at + width + 1] as number) * fx;
  return top * (1 - fy) + low * fy;
}

/** Mean 0 and length 1, in place. Returns the spread there was. */
function normalise(v: Float32Array): number {
  let mean = 0;
  for (let i = 0; i < v.length; i++) mean += v[i] as number;
  mean /= v.length;
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    const d = (v[i] as number) - mean;
    v[i] = d;
    sum += d * d;
  }
  const length = Math.sqrt(sum);
  if (length > 1e-9) for (let i = 0; i < v.length; i++) v[i] = (v[i] as number) / length;
  return length / Math.sqrt(v.length);
}

function cut(grey: Grey, pose: Pose, radius: number, out: Float32Array): number {
  const side = radius * 2 + 1;
  for (let v = 0; v < side; v++) {
    for (let u = 0; u < side; u++) {
      const [dx, dy] = [u - radius, v - radius];
      out[v * side + u] = sample(
        grey,
        pose.x + pose.a * dx - pose.b * dy,
        pose.y + pose.b * dx + pose.a * dy,
      );
    }
  }
  return normalise(out);
}

const dot = (p: Float32Array, q: Float32Array) => {
  let sum = 0;
  for (let i = 0; i < p.length; i++) sum += (p[i] as number) * (q[i] as number);
  return sum;
};

/** Inverse of a symmetric 4 × 4 matrix by elimination, or null. */
function invert4(m: Float64Array): Float64Array | null {
  const a = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) => (c < 4 ? (m[r * 4 + c] as number) : c - 4 === r ? 1 : 0)),
  );
  for (let c = 0; c < 4; c++) {
    let best = c;
    for (let r = c + 1; r < 4; r++) {
      if (Math.abs(a[r]?.[c] as number) > Math.abs(a[best]?.[c] as number)) best = r;
    }
    [a[c], a[best]] = [a[best] as number[], a[c] as number[]];
    const row = a[c] as number[];
    const by = row[c] as number;
    if (Math.abs(by) < 1e-12) return null;
    for (let k = 0; k < 8; k++) row[k] = (row[k] as number) / by;
    for (let r = 0; r < 4; r++) {
      const other = a[r] as number[];
      const f = other[c] as number;
      if (r !== c)
        for (let k = 0; k < 8; k++) other[k] = (other[k] as number) - f * (row[k] as number);
    }
  }
  return new Float64Array(a.flatMap((r) => r.slice(4)));
}

function pieceAt(grey: Grey, pose: Pose, radius: number): Piece | null {
  const side = radius * 2 + 1;
  const count = side * side;
  // One more all round, for the slopes at the edge.
  const wide = new Float32Array((side + 2) ** 2);
  const spread = cut(grey, pose, radius + 1, wide);
  const norm = new Float32Array(count);
  const steep = new Float32Array(count * 4);
  const w = side + 2;
  for (let v = 0; v < side; v++) {
    for (let u = 0; u < side; u++) {
      const p = (v + 1) * w + u + 1;
      const i = v * side + u;
      norm[i] = wide[p] as number;
    }
  }
  let mean = 0;
  for (let i = 0; i < count; i++) mean += norm[i] as number;
  mean /= count;
  let length = 0;
  for (let i = 0; i < count; i++) length += ((norm[i] as number) - mean) ** 2;
  length = Math.sqrt(length);
  if (spread < FLAT || length < 1e-9) return null;
  for (let v = 0; v < side; v++) {
    for (let u = 0; u < side; u++) {
      const p = (v + 1) * w + u + 1;
      const i = v * side + u;
      const gx = ((wide[p + 1] as number) - (wide[p - 1] as number)) / 2 / length;
      const gy = ((wide[p + w] as number) - (wide[p - w] as number)) / 2 / length;
      const [dx, dy] = [u - radius, v - radius];
      steep[i * 4] = gx * dx + gy * dy;
      steep[i * 4 + 1] = gy * dx - gx * dy;
      steep[i * 4 + 2] = gx;
      steep[i * 4 + 3] = gy;
      norm[i] = ((norm[i] as number) - mean) / length;
    }
  }
  // What a change of brightness or contrast looks like is taken out of the slopes.
  for (let k = 0; k < 4; k++) {
    let [flat, like] = [0, 0];
    for (let i = 0; i < count; i++) {
      flat += steep[i * 4 + k] as number;
      like += (steep[i * 4 + k] as number) * (norm[i] as number);
    }
    flat /= count;
    for (let i = 0; i < count; i++) {
      steep[i * 4 + k] = (steep[i * 4 + k] as number) - flat - like * (norm[i] as number);
    }
  }
  const h = new Float64Array(16);
  for (let i = 0; i < count; i++) {
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        h[r * 4 + c] =
          (h[r * 4 + c] as number) + (steep[i * 4 + r] as number) * (steep[i * 4 + c] as number);
      }
    }
  }
  // An edge or a smooth blob says little about size and turn: then they stay as they are.
  const firm = 0.02 * radius * radius * ((h[10] as number) + (h[15] as number));
  h[0] = (h[0] as number) + firm;
  h[5] = (h[5] as number) + firm;
  // A straight edge does not hold the point along itself; it then stays where it is expected.
  const still = 0.002 * ((h[10] as number) + (h[15] as number));
  h[10] = (h[10] as number) + still;
  h[15] = (h[15] as number) + still;
  const inverse = invert4(h);
  return inverse && { norm, steep, inverse };
}

/** Whether there is anything at a place that can be followed. */
export const canFollow = (grey: Grey, x: number, y: number, radius: number): boolean =>
  pieceAt(grey, { a: 1, b: 0, x, y }, radius) !== null;

export class Tracker {
  private readonly first: Piece;
  private last: Piece;
  private pose: Pose;
  private speed: [number, number] = [0, 0];
  private away = 0;
  private readonly radius: number;
  private readonly search: number;
  private readonly patience: number;
  private readonly cutout: Float32Array;

  /** Null when the place is too plain to follow. */
  static at(grey: Grey, x: number, y: number, options: TrackOptions = {}): Tracker | null {
    const radius = clamp(Math.round(options.radius ?? 16), 4, 64);
    const piece = pieceAt(grey, { a: 1, b: 0, x, y }, radius);
    return piece && new Tracker(piece, { a: 1, b: 0, x, y }, radius, options);
  }

  private constructor(piece: Piece, pose: Pose, radius: number, options: TrackOptions) {
    this.first = piece;
    this.last = piece;
    this.pose = pose;
    this.radius = radius;
    this.search = clamp(options.search ?? Math.max(48, radius * 3), 4, 400);
    this.patience = options.patience ?? 15;
    this.cutout = new Float32Array((radius * 2 + 1) ** 2);
  }

  /** Where the point is in the next picture; null once it has been out of sight for too long. */
  next(grey: Grey): Tracked | null {
    const guess: Pose = {
      ...this.pose,
      x: this.pose.x + this.speed[0],
      y: this.pose.y + this.speed[1],
    };
    const reach = Math.min(400, this.search * (1 + this.away * 0.15));
    // A place far from the expected one must match better to be believed.
    const wanted = ({ x, y }: Pose) => {
      const far = Math.min(1, Math.hypot(x - guess.x, y - guess.y) / this.radius);
      return this.away ? FOUND : SEEN + (FOUND - SEEN) * far;
    };
    let best: { pose: Pose; match: number; first: boolean } | null = null;
    for (const start of this.look(grey, guess, reach)) {
      let found = this.fit(grey, this.last, start);
      let first = this.last === this.first;
      if (!first) {
        const again = this.fit(grey, this.first, found.pose);
        const near = Math.hypot(again.pose.x - found.pose.x, again.pose.y - found.pose.y);
        if (again.match >= TRUST && near < this.radius / 2) [found, first] = [again, true];
      }
      if (!best || found.match > best.match + 0.02) best = { ...found, first };
    }
    const inside = (p: Pose) =>
      p.x >= 0 && p.y >= 0 && p.x <= grey.width - 1 && p.y <= grey.height - 1;
    if (!best || best.match < wanted(best.pose) || !inside(best.pose)) {
      this.away++;
      if (this.away > this.patience) return null;
      this.pose = guess;
      this.speed = [this.speed[0] * 0.9, this.speed[1] * 0.9];
      return this.said(best?.match ?? 0, false);
    }
    const moved: [number, number] = [best.pose.x - this.pose.x, best.pose.y - this.pose.y];
    this.speed = this.away ? [0, 0] : moved;
    this.away = 0;
    this.pose = best.pose;
    if (best.match < RENEW && best.match > SETTLED && this.changedAllOver(grey, best.pose)) {
      this.last = this.renewed(grey) ?? this.last;
    } else if (best.first) this.last = this.first;
    return this.said(best.match, true);
  }

  /**
   * The thing itself looks different, rather than something passing in front of a part of it. The
   * latter must not be learnt, or the point would leave with it.
   */
  private changedAllOver(grey: Grey, pose: Pose): boolean {
    const { cutout, last, radius } = this;
    cut(grey, pose, radius, cutout);
    const side = radius * 2 + 1;
    const off = new Float64Array(PARTS * PARTS);
    let sum = 0;
    for (let i = 0; i < cutout.length; i++) {
      const d = ((cutout[i] as number) - (last.norm[i] as number)) ** 2;
      const [u, v] = [i % side, Math.floor(i / side)];
      const part = Math.floor((v * PARTS) / side) * PARTS + Math.floor((u * PARTS) / side);
      off[part] = (off[part] as number) + d;
      sum += d;
    }
    return Math.max(...off) < (UNEVEN * sum) / off.length;
  }

  private renewed = (grey: Grey) => pieceAt(grey, this.pose, this.radius);

  private said(match: number, seen: boolean): Tracked {
    const { a, b, x, y } = this.pose;
    return {
      x,
      y,
      scale: Math.hypot(a, b),
      rotation: (Math.atan2(b, a) * 180) / Math.PI,
      match,
      seen,
    };
  }

  /** The likeliest places around a guess, by correlation on smaller pictures. */
  private look(grey: Grey, guess: Pose, reach: number): Pose[] {
    let small = grey;
    let by = 1;
    while (this.radius / (by * 2) >= 5 && by < 8) {
      small = halve(small);
      by *= 2;
    }
    // Halving moves the middle of a pixel.
    const down = (v: number) => (v + 0.5) / by - 0.5;
    const up = (v: number) => (v + 0.5) * by - 0.5;
    const r = Math.max(4, Math.round(this.radius / by));
    const side = r * 2 + 1;
    const piece = this.shrunk(by, r, guess);
    const n = Math.ceil(reach / by);
    const [cx, cy] = [Math.round(down(guess.x)), Math.round(down(guess.y))];
    const span = n * 2 + 1;
    const scores = new Float32Array(span * span).fill(-1);
    const { data, width, height } = small;
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const [x, y] = [cx + i, cy + j];
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        let [sum, squares, like] = [0, 0, 0];
        for (let v = 0; v < side; v++) {
          const row = clamp(y + v - r, 0, height - 1) * width;
          for (let u = 0; u < side; u++) {
            const value = data[row + clamp(x + u - r, 0, width - 1)] as number;
            sum += value;
            squares += value * value;
            like += value * (piece[v * side + u] as number);
          }
        }
        const spread = Math.sqrt(Math.max(1e-9, squares - (sum * sum) / (side * side)));
        const far = (i * i + j * j) / (n * n);
        // Of two alike the nearer one: windows in a house, leaves on a tree.
        scores[(j + n) * span + i + n] = like / spread - 0.08 * far;
      }
    }
    const out: Pose[] = [];
    for (let k = 0; k < 3; k++) {
      let top = -1;
      let at = -1;
      for (let i = 0; i < scores.length; i++) {
        if ((scores[i] as number) > top) [top, at] = [scores[i] as number, i];
      }
      if (at < 0 || top < 0.3) break;
      const [i, j] = [at % span, Math.floor(at / span)];
      out.push({ ...guess, x: up(cx + i - n), y: up(cy + j - n) });
      for (let y = Math.max(0, j - r); y <= Math.min(span - 1, j + r); y++) {
        for (let x = Math.max(0, i - r); x <= Math.min(span - 1, i + r); x++)
          scores[y * span + x] = -1;
      }
    }
    return out.length ? out : [guess];
  }

  /** The last piece as it should look now, on a smaller picture. */
  private shrunk(by: number, r: number, guess: Pose): Float32Array {
    const side = this.radius * 2 + 1;
    const from: Grey = { data: this.last.norm, width: side, height: side };
    const { a: p, b: q } = guess;
    const whole = p * p + q * q;
    const out = new Float32Array((r * 2 + 1) ** 2);
    for (let v = -r, i = 0; v <= r; v++) {
      for (let u = -r; u <= r; u++, i++) {
        let sum = 0;
        for (let k = 0; k < by * by; k++) {
          const dx = u * by + (k % by) - (by - 1) / 2;
          const dy = v * by + Math.floor(k / by) - (by - 1) / 2;
          sum += sample(
            from,
            this.radius + (p * dx + q * dy) / whole,
            this.radius + (p * dy - q * dx) / whole,
          );
        }
        out[i] = sum;
      }
    }
    normalise(out);
    return out;
  }

  /** Moves a pose until the piece fits best. */
  private fit(grey: Grey, piece: Piece, start: Pose): { pose: Pose; match: number } {
    const { cutout } = this;
    const { norm, steep, inverse } = piece;
    let pose = start;
    let best = { pose: start, match: -1 };
    for (let round = 0; round < 25; round++) {
      cut(grey, pose, this.radius, cutout);
      const match = dot(cutout, norm);
      if (match > best.match) best = { pose, match };
      else if (match < best.match - 0.05) break;
      const g = [0, 0, 0, 0];
      for (let i = 0; i < norm.length; i++) {
        const off = (cutout[i] as number) / Math.max(0.2, match) - (norm[i] as number);
        for (let k = 0; k < 4; k++) g[k] = (g[k] as number) + (steep[i * 4 + k] as number) * off;
      }
      const d = [0, 1, 2, 3].map((r) =>
        g.reduce((sum, v, c) => sum + (inverse[r * 4 + c] as number) * v, 0),
      ) as [number, number, number, number];
      const step = Math.hypot(d[2], d[3]);
      const most = this.radius / 2;
      const hold = step > most ? most / step : 1;
      const [da, db] = [clamp(d[0], -0.1, 0.1), clamp(d[1], -0.1, 0.1)];
      const [dx, dy] = [d[2] * hold, d[3] * hold];
      // The pose after the step undone: W ∘ D⁻¹.
      const size = (1 + da) ** 2 + db ** 2;
      const [ia, ib] = [(1 + da) / size, -db / size];
      const [tx, ty] = [-(ia * dx - ib * dy), -(ib * dx + ia * dy)];
      const next = {
        a: pose.a * ia - pose.b * ib,
        b: pose.b * ia + pose.a * ib,
        x: pose.x + pose.a * tx - pose.b * ty,
        y: pose.y + pose.b * tx + pose.a * ty,
      };
      const scale = Math.hypot(next.a, next.b);
      if (!(scale > 0.2 && scale < 5)) break;
      pose = next;
      if (step < 0.003 && Math.abs(da) + Math.abs(db) < 1e-4) break;
    }
    return best;
  }
}
