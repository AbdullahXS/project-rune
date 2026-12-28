/**
 * From a model's small, soft mask to an edge at the picture's own size.
 *
 * Near the edge every pixel is a mix of the subject's colour F and the background's B. Both are
 * known from the areas the model is sure of, close by, with how much they vary there. The mask's
 * value p is the expectation; the share of the subject is then the likeliest one given the pixel's
 * colour (one step of Bayesian matting, Chuang et al. 2001, in closed form for a single unknown).
 * Where F and B look alike or vary a lot, the colour says little and the mask's own value stays.
 */
import { type Field, type Matte, type Pixels, resample, resizeField, within } from "./pixels.ts";

/** Longest side of the copy on which the colours of subject and background are gathered. */
const STATS = 640;
/** Red, green, blue, their squares, and how much was gathered. */
const N = 7;

interface Level {
  w: number;
  h: number;
  v: Float32Array;
}

/** Means and variances around every pixel, from the nearest pixels that have a weight. */
function gather(colour: Float32Array, weight: Float32Array, w: number, h: number): Float32Array {
  const levels: Level[] = [{ w, h, v: new Float32Array(w * h * N) }];
  const base = (levels[0] as Level).v;
  for (let i = 0; i < w * h; i++) {
    const g = weight[i] as number;
    if (!g) continue;
    for (let c = 0; c < 3; c++) {
      const x = colour[i * 4 + c] as number;
      base[i * N + c] = x * g;
      base[i * N + 3 + c] = x * x * g;
    }
    base[i * N + 6] = g;
  }
  for (let last = levels[0] as Level; last.w > 1 || last.h > 1; ) {
    const lw = Math.ceil(last.w / 2);
    const lh = Math.ceil(last.h / 2);
    const v = new Float32Array(lw * lh * N);
    for (let y = 0; y < last.h; y++) {
      for (let x = 0; x < last.w; x++) {
        const from = (y * last.w + x) * N;
        if (!last.v[from + 6]) continue;
        const to = ((y >> 1) * lw + (x >> 1)) * N;
        for (let c = 0; c < N; c++) v[to + c]! += last.v[from + c] as number;
      }
    }
    last = { w: lw, h: lh, v };
    levels.push(last);
  }
  // Back down: what a level lacks is filled up from the coarser one, in proportion.
  const ENOUGH = 12;
  for (let k = levels.length - 2; k >= 0; k--) {
    const { w: fw, h: fh, v } = levels[k] as Level;
    const up = levels[k + 1] as Level;
    for (let y = 0; y < fh; y++) {
      const v1 = Math.max(0, Math.min(up.h - 1, (y + 0.5) / 2 - 0.5));
      const y0 = Math.floor(v1);
      const y1 = Math.min(up.h - 1, y0 + 1);
      for (let x = 0; x < fw; x++) {
        const at = (y * fw + x) * N;
        const have = v[at + 6] as number;
        if (have >= ENOUGH) continue;
        const u1 = Math.max(0, Math.min(up.w - 1, (x + 0.5) / 2 - 0.5));
        const x0 = Math.floor(u1);
        const x1 = Math.min(up.w - 1, x0 + 1);
        const fx = u1 - x0;
        const fy = v1 - y0;
        const a = (y0 * up.w + x0) * N;
        const b = (y0 * up.w + x1) * N;
        const c = (y1 * up.w + x0) * N;
        const d = (y1 * up.w + x1) * N;
        const mix = (i: number) =>
          ((up.v[a + i] as number) * (1 - fx) + (up.v[b + i] as number) * fx) * (1 - fy) +
          ((up.v[c + i] as number) * (1 - fx) + (up.v[d + i] as number) * fx) * fy;
        const there = mix(6);
        if (!there) continue;
        const k2 = (ENOUGH - have) / there;
        for (let i = 0; i < N; i++) v[at + i]! += mix(i) * k2;
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    const g = base[i * N + 6] as number;
    if (!g) continue;
    for (let c = 0; c < 3; c++) {
      const mean = (base[i * N + c] as number) / g;
      base[i * N + c] = mean;
      base[i * N + 3 + c] = Math.max(0, (base[i * N + 3 + c] as number) / g - mean * mean);
    }
  }
  return base;
}

/** Runs `line` over every row, then every column; columns are turned into rows for the memory's sake. */
function bothWays(
  from: Float32Array,
  w: number,
  h: number,
  line: (source: Float32Array, at: number, length: number, out: Float32Array) => void,
): Float32Array {
  const once = (source: Float32Array, length: number, lines: number) => {
    const out = new Float32Array(source.length);
    const row = new Float32Array(length);
    for (let y = 0; y < lines; y++) {
      line(source, y * length, length, row);
      for (let x = 0; x < length; x++) out[x * lines + y] = row[x] as number;
    }
    return out;
  };
  return once(once(from, w, h), h, w);
}

/** Largest or smallest value within `r` along both directions (van Herk: the same time for any r). */
function extreme(from: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array {
  const size = r * 2 + 1;
  const edge = max ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  const room = Math.max(w, h) + size * 2;
  const ahead = new Float32Array(room);
  const back = new Float32Array(room);
  return bothWays(from, w, h, (source, at, length, out) => {
    const n = length + r * 2;
    const value = (i: number) => (i < r || i >= length + r ? edge : (source[at + i - r] as number));
    for (let i = 0; i < n; i++) {
      const v = value(i);
      const old = ahead[i - 1] as number;
      ahead[i] = i % size === 0 ? v : max === v > old ? v : old;
    }
    for (let i = n - 1; i >= 0; i--) {
      const v = value(i);
      const old = back[i + 1] as number;
      back[i] = i === n - 1 || (i + 1) % size === 0 ? v : max === v > old ? v : old;
    }
    for (let i = 0; i < length; i++) {
      const p = back[i] as number;
      const q = ahead[Math.min(n - 1, i + r * 2)] as number;
      out[i] = max === p > q ? p : q;
    }
  });
}

/** Mean over a box, both directions; edges repeat. */
export function boxBlur(from: Float32Array, w: number, h: number, r: number): Float32Array {
  return bothWays(from, w, h, (source, at, length, out) => {
    const last = at + length - 1;
    let sum = 0;
    for (let d = -r; d <= r; d++) sum += source[Math.max(at, Math.min(last, at + d))] as number;
    for (let i = 0; i < length; i++) {
      out[i] = sum / (r * 2 + 1);
      const enter = at + i + r + 1;
      const leave = at + i - r;
      sum +=
        (source[enter > last ? last : enter] as number) -
        (source[leave < at ? at : leave] as number);
    }
  });
}

export interface RefineOptions {
  /** How far from the model's edge hair is looked for, as a share of the longest side. */
  reach?: number;
  /** 0 keeps the enlarged mask, 1 follows the colours fully. */
  detail?: number;
}

/** The matte at the picture's size. */
export function refine(picture: Pixels, mask: Field, options: RefineOptions = {}): Matte {
  const { width, height, data } = picture;
  const detail = Math.max(0, Math.min(1, options.detail ?? 1));
  const [w, h] = within(width, height, STATS);
  const small = new Float32Array(w * h * 4);
  resample(data, 4, [width, height], [w, h], small, "bilinear");
  const p = resizeField(mask, w, h, mask.width > w ? "bilinear" : "bicubic").data;
  for (let i = 0; i < p.length; i++) p[i] = Math.max(0, Math.min(1, p[i] as number));

  const r = Math.max(2, Math.round((options.reach ?? 0.02) * Math.max(w, h)));
  // Sure of a pixel only where nothing else is within half the reach.
  const half = Math.max(1, Math.round(r / 2));
  const low = extreme(p, w, h, half, false);
  const high = extreme(p, w, h, half, true);
  const inside = low.map((v) => (v > 0.9 ? 1 : 0));
  const outside = high.map((v) => (v < 0.1 ? 1 : 0));
  const F = gather(small, inside, w, h);
  const B = gather(small, outside, w, h);
  // How far the matte may leave the mask: freely at the edge, not at all beyond the reach.
  const spread = extreme(
    p.map((v) => 4 * v * (1 - v)),
    w,
    h,
    half,
    true,
  );
  const doubt = boxBlur(spread, w, h, half);

  const out = new Uint8ClampedArray(width * height);
  const full = { data: new Float32Array(width), y: -1 };
  const rowOf = rowReader(mask, width, height);
  const kx = w / width;
  const ky = h / height;
  // Eight bits of rounding and the picture's own noise.
  const NOISE = 5 * 5;
  for (let y = 0; y < height; y++) {
    rowOf(y, full.data);
    const sy = Math.max(0, Math.min(h - 1, (y + 0.5) * ky - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const prior = Math.max(0, Math.min(1, full.data[x] as number));
      const sx = Math.max(0, Math.min(w - 1, (x + 0.5) * kx - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const a = y0 * w + x0;
      const b = y0 * w + x1;
      const c = y1 * w + x0;
      const d = y1 * w + x1;
      const wa = (1 - fx) * (1 - fy);
      const wb = fx * (1 - fy);
      const wc = (1 - fx) * fy;
      const wd = fx * fy;
      const unsure =
        ((doubt[a] as number) * wa +
          (doubt[b] as number) * wb +
          (doubt[c] as number) * wc +
          (doubt[d] as number) * wd) *
        detail;
      const opaque = (data[i * 4 + 3] as number) / 255;
      if (unsure < 0.004) {
        out[i] = prior * 255 * opaque;
        continue;
      }
      const at = (f: Float32Array, k: number) =>
        (f[a * N + k] as number) * wa +
        (f[b * N + k] as number) * wb +
        (f[c * N + k] as number) * wc +
        (f[d * N + k] as number) * wd;
      if (!at(F, 6) || !at(B, 6)) {
        out[i] = prior * 255 * opaque;
        continue;
      }
      let along = 0;
      let length = 0;
      let varF = 0;
      let varB = 0;
      for (let k = 0; k < 3; k++) {
        const bk = at(B, k);
        const dk = at(F, k) - bk;
        along += ((data[i * 4 + k] as number) - bk) * dk;
        length += dk * dk;
        varF += at(F, 3 + k) * dk * dk;
        varB += at(B, 3 + k) * dk * dk;
      }
      if (length < 1) {
        out[i] = prior * 255 * opaque;
        continue;
      }
      // Variances along the line from B to F; which of them counts depends on the mix itself.
      varF /= length;
      varB /= length;
      const trust = (0.35 * unsure) ** 2;
      let share = prior;
      for (let round = 0; round < 3; round++) {
        const noise = NOISE + share * share * varF + (1 - share) ** 2 * varB;
        share = (along / noise + prior / trust) / (length / noise + 1 / trust);
        share = share < 0 ? 0 : share > 1 ? 1 : share;
      }
      out[i] = share * 255 * opaque;
    }
  }
  return { width, height, data: out };
}

/** Reads a field enlarged to another size, one row at a time. */
function rowReader(from: Field, width: number, height: number) {
  const { width: w, height: h, data } = from;
  return (y: number, out: Float32Array) => {
    const sy = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / height - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      out[x] =
        ((data[y0 * w + x0] as number) * (1 - fx) + (data[y0 * w + x1] as number) * fx) * (1 - fy) +
        ((data[y1 * w + x0] as number) * (1 - fx) + (data[y1 * w + x1] as number) * fx) * fy;
    }
  };
}

/** The same mask only enlarged, for comparison and for hard edges. */
export function enlargeMask(mask: Field, width: number, height: number): Matte {
  const out = resizeField(mask, width, height, "bilinear");
  return { width, height, data: new Uint8ClampedArray(out.data.map((v) => v * 255)) };
}

const TILE = 512;
/** The wide look around is taken on a copy this much smaller. */
const LESS = 4;

/**
 * Takes the old background's colour out of half-transparent pixels, in place, and applies the
 * matte. Otherwise hair cut from a green lawn stays green. Blur fusion (Forte, "Approximate Fast
 * Foreground Colour Estimation", 2021), twice: wide, then close; only in tiles that need it.
 */
export function cutOut(picture: Pixels, matte: Matte): void {
  const { width, height, data } = picture;
  if (matte.width !== width || matte.height !== height)
    throw new Error("The mask has another size");
  const wide = Math.max(2, Math.min(12, Math.round(Math.max(width, height) / 40 / LESS)));
  const near = 4;
  const margin = (wide * 2 + near) * LESS;
  // Tiles read their neighbours' colours as they were.
  const source = new Uint8ClampedArray(data);
  for (let ty = 0; ty < height; ty += TILE) {
    for (let tx = 0; tx < width; tx += TILE) {
      const right = Math.min(width, tx + TILE);
      const bottom = Math.min(height, ty + TILE);
      const mixed = mixedIn(matte, tx, ty, right, bottom);
      if (mixed) {
        const x0 = Math.max(0, mixed.left - margin);
        const y0 = Math.max(0, mixed.top - margin);
        const w = Math.min(width, mixed.right + margin) - x0;
        const h = Math.min(height, mixed.bottom + margin) - y0;
        foreground(source, matte, x0, y0, w, h, wide, near, (x, y, c, v) => {
          if (x < tx || y < ty || x >= right || y >= bottom) return;
          const i = y * width + x;
          const m = matte.data[i] as number;
          if (m > 0 && m < 253) data[i * 4 + c] = v;
        });
      }
      for (let y = ty; y < bottom; y++) {
        for (let i = y * width + tx; i < y * width + right; i++) {
          data[i * 4 + 3] = ((data[i * 4 + 3] as number) * (matte.data[i] as number)) / 255;
        }
      }
    }
  }
}

/** The smallest box around the half-transparent pixels of a tile. */
function mixedIn(matte: Matte, x0: number, y0: number, x1: number, y1: number) {
  let left = x1;
  let right = 0;
  let top = y1;
  let bottom = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const m = matte.data[y * matte.width + x] as number;
      if (m <= 2 || m >= 253) continue;
      if (x < left) left = x;
      if (x >= right) right = x + 1;
      if (y < top) top = y;
      bottom = y + 1;
    }
  }
  return right ? { left, top, right, bottom } : null;
}

/** How much each pixel says about the subject's and the background's colour, and their blurs. */
interface Say {
  front: Float32Array;
  behind: Float32Array;
  frontSum: Float32Array;
  behindSum: Float32Array;
}
/** Half-transparent pixels hold both colours; a power lets the pure ones speak louder. */
function sayOf(a: Float32Array, w: number, h: number, r: number, power: number): Say {
  const front = a.map((v) => v ** power);
  const behind = a.map((v) => (1 - v) ** power);
  return {
    front,
    behind,
    frontSum: boxBlur(front, w, h, r),
    behindSum: boxBlur(behind, w, h, r),
  };
}

/** One step: colours of subject and background spread by a blur, then made to add up to the picture. */
function fuse(
  I: Float32Array,
  F: Float32Array,
  B: Float32Array,
  a: Float32Array,
  say: Say,
  w: number,
  h: number,
  r: number,
): [Float32Array, Float32Array] {
  const n = w * h;
  const f = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    f[i] = (F[i] as number) * (say.front[i] as number);
    b[i] = (B[i] as number) * (say.behind[i] as number);
  }
  const front = boxBlur(f, w, h, r);
  const behind = boxBlur(b, w, h, r);
  // Far from any pure pixel the pixel's own colour is the best guess.
  const LITTLE = 1e-4;
  for (let i = 0; i < n; i++) {
    const m = a[i] as number;
    const fm =
      ((front[i] as number) + LITTLE * (F[i] as number)) / ((say.frontSum[i] as number) + LITTLE);
    const bm =
      ((behind[i] as number) + LITTLE * (B[i] as number)) / ((say.behindSum[i] as number) + LITTLE);
    const v = fm + m * ((I[i] as number) - m * fm - (1 - m) * bm);
    front[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    behind[i] = bm;
  }
  return [front, behind];
}

function foreground(
  data: Uint8ClampedArray,
  matte: Matte,
  x0: number,
  y0: number,
  w: number,
  h: number,
  wide: number,
  near: number,
  put: (x: number, y: number, channel: number, value: number) => void,
): void {
  const { width } = matte;
  const a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++)
      a[y * w + x] = (matte.data[(y + y0) * width + x + x0] as number) / 255;
  }
  const sw = Math.max(1, Math.round(w / LESS));
  const sh = Math.max(1, Math.round(h / LESS));
  const less = (v: Float32Array) =>
    resizeField({ width: w, height: h, data: v }, sw, sh, "bilinear").data;
  const more = (v: Float32Array) =>
    resizeField({ width: sw, height: sh, data: v }, w, h, "bilinear").data;
  const sa = less(a);
  const around = sayOf(sa, sw, sh, wide, 6);
  const close = sayOf(a, w, h, near, 1);
  const I = new Float32Array(w * h);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++)
        I[y * w + x] = data[((y + y0) * width + x + x0) * 4 + c] as number;
    }
    const si = less(I);
    const [sf, sb] = fuse(si, si, si, sa, around, sw, sh, wide);
    const [F] = fuse(I, more(sf), more(sb), a, close, w, h, near);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) put(x + x0, y + y0, c, F[y * w + x] as number);
    }
  }
}
