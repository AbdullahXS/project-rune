/**
 * Healing and filling without a trained model.
 *
 * `heal` keeps the texture of the source and takes tone and colour from around the target: the
 * difference between the two is known along the rim and spread evenly over the inside (a membrane,
 * Pérez et al. 2003). `contentFill` builds missing parts from patches of the surroundings, outlines
 * first (Criminisi et al. 2004), by a full search over a small copy.
 */
import { grow, intersect, type Rect } from "../surface.ts";

/** Solves for a smooth sheet through the known values. `known` 0 marks what is to be found. */
export function membrane(
  v: Float32Array,
  known: Uint8Array,
  width: number,
  height: number,
  ch: number,
) {
  // From coarse to fine: a guess from averages of what is known, then smoothing.
  if (width > 8 && height > 8) {
    const w = Math.ceil(width / 2);
    const h = Math.ceil(height / 2);
    const small = new Float32Array(w * h * ch);
    const count = new Float32Array(w * h);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!known[i]) continue;
        const o = (y >> 1) * w + (x >> 1);
        count[o] = (count[o] as number) + 1;
        for (let c = 0; c < ch; c++)
          small[o * ch + c] = (small[o * ch + c] as number) + (v[i * ch + c] as number);
      }
    }
    const has = new Uint8Array(w * h);
    for (let i = 0; i < has.length; i++) {
      const n = count[i] as number;
      if (!n) continue;
      has[i] = 1;
      for (let c = 0; c < ch; c++) small[i * ch + c] = (small[i * ch + c] as number) / n;
    }
    membrane(small, has, w, h, ch);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (known[i]) continue;
        const o = (y >> 1) * w + (x >> 1);
        for (let c = 0; c < ch; c++) v[i * ch + c] = small[o * ch + c] as number;
      }
    }
  }
  const rounds = Math.min(60, Math.max(width, height) * 2);
  for (let round = 0; round < rounds; round++) {
    let most = 0;
    for (let odd = 0; odd < 2; odd++) {
      for (let y = 0; y < height; y++) {
        for (let x = (y + odd) & 1; x < width; x += 2) {
          const i = y * width + x;
          if (known[i]) continue;
          for (let c = 0; c < ch; c++) {
            let sum = 0;
            let n = 0;
            if (x) {
              sum += v[(i - 1) * ch + c] as number;
              n++;
            }
            if (x < width - 1) {
              sum += v[(i + 1) * ch + c] as number;
              n++;
            }
            if (y) {
              sum += v[(i - width) * ch + c] as number;
              n++;
            }
            if (y < height - 1) {
              sum += v[(i + width) * ch + c] as number;
              n++;
            }
            const was = v[i * ch + c] as number;
            const to = was + (sum / n - was) * 1.5;
            most = Math.max(most, Math.abs(to - was));
            v[i * ch + c] = to;
          }
        }
      }
    }
    if (most < 0.05) break;
  }
}

/** RGBA in and out. Where `cover` is above nothing the result is the source, toned to fit in. */
export function heal(
  here: Uint8ClampedArray,
  from: Uint8ClampedArray,
  cover: ArrayLike<number>,
  width: number,
  height: number,
): Uint8ClampedArray {
  // The sheet is smooth, so a large one is found on a smaller grid.
  const k = Math.max(1, Math.ceil(Math.max(width, height) / 400));
  const w = Math.ceil(width / k);
  const h = Math.ceil(height / k);
  const sheet = new Float32Array(w * h * 3);
  const count = new Float32Array(w * h);
  const known = new Uint8Array(w * h);
  const covered = new Uint8Array(w * h);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = Math.floor(y / k) * w + Math.floor(x / k);
      if ((cover[i] as number) > 0.004) {
        covered[o] = 1;
        continue;
      }
      if (!here[i * 4 + 3] || !from[i * 4 + 3]) continue;
      count[o] = (count[o] as number) + 1;
      for (let c = 0; c < 3; c++) {
        sheet[o * 3 + c] =
          (sheet[o * 3 + c] as number) + (here[i * 4 + c] as number) - (from[i * 4 + c] as number);
      }
    }
  }
  for (let i = 0; i < known.length; i++) {
    const n = count[i] as number;
    if (!n) continue;
    known[i] = covered[i] && n < (k * k) / 2 ? 0 : 1;
    for (let c = 0; c < 3; c++) sheet[i * 3 + c] = (sheet[i * 3 + c] as number) / n;
  }
  membrane(sheet, known, w, h, 3);
  const out = here.slice();
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(h - 1, (y + 0.5) / k - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if ((cover[i] as number) <= 0) continue;
      const sx = Math.max(0, Math.min(w - 1, (x + 0.5) / k - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      for (let c = 0; c < 3; c++) {
        const at = (px: number, py: number) => sheet[(py * w + px) * 3 + c] as number;
        const d =
          (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) +
          (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
        out[i * 4 + c] = (from[i * 4 + c] as number) + d;
      }
      out[i * 4 + 3] = from[i * 4 + 3] as number;
    }
  }
  return out;
}

const HALF = 4;
const LARGEST = 200;

/**
 * Fills the hole (1 inside) from around it. `read` gives RGBA of any part of the picture; `area` is
 * where `hole` lies. Returns RGBA for `area`.
 */
export function contentFill(
  read: (area: Rect) => Uint8ClampedArray,
  hole: Uint8Array,
  area: Rect,
  within: Rect,
  signal?: { aborted: boolean },
): Uint8ClampedArray {
  const around = intersect(
    grow(area, Math.min(1200, Math.max(24, Math.round(Math.max(area.width, area.height) * 0.9)))),
    within,
  );
  const full = read(around);
  const k = Math.max(1, Math.max(around.width, around.height) / LARGEST);
  const w = Math.max(1, Math.floor(around.width / k));
  const h = Math.max(1, Math.floor(around.height / k));
  const inHole = (x: number, y: number) => {
    const px = x + around.x - area.x;
    const py = y + around.y - area.y;
    return (
      px >= 0 && py >= 0 && px < area.width && py < area.height && hole[py * area.width + px] === 1
    );
  };
  const rgb = new Float32Array(w * h * 3);
  /** 0 to fill, 1 original, 2 filled. */
  const state = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let n = 0;
      let open = false;
      const x1 = Math.max(Math.floor(x * k) + 1, Math.floor((x + 1) * k));
      const y1 = Math.max(Math.floor(y * k) + 1, Math.floor((y + 1) * k));
      for (let py = Math.floor(y * k); py < Math.min(y1, around.height); py++) {
        for (let px = Math.floor(x * k); px < Math.min(x1, around.width); px++) {
          const o = (py * around.width + px) * 4;
          if (inHole(px, py) || !full[o + 3]) open = true;
          else {
            n++;
            for (let c = 0; c < 3; c++)
              rgb[i * 3 + c] = (rgb[i * 3 + c] as number) + (full[o + c] as number);
          }
        }
      }
      if (n) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (rgb[i * 3 + c] as number) / n;
      state[i] = open ? 0 : 1;
    }
  }
  const offsets = patches(rgb, state, w, h, signal);
  const out = new Uint8ClampedArray(area.width * area.height * 4);
  const picked = new Uint8Array(area.width * area.height);
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const o = (y * area.width + x) * 4;
      const ax = x + area.x - around.x;
      const ay = y + area.y - around.y;
      const own = (ay * around.width + ax) * 4;
      if (!hole[y * area.width + x]) {
        for (let c = 0; c < 4; c++) out[o + c] = full[own + c] as number;
        continue;
      }
      // Neighbouring cells of the small copy may come from different places; blend across them.
      const sx = (ax + 0.5) / k - 0.5;
      const sy = (ay + 0.5) / k - 0.5;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      let total = 0;
      const sum = [0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const cx = Math.max(0, Math.min(w - 1, x0 + (j & 1)));
        const cy = Math.max(0, Math.min(h - 1, y0 + (j >> 1)));
        const weight = (j & 1 ? sx - x0 : 1 - sx + x0) * (j >> 1 ? sy - y0 : 1 - sy + y0);
        if (weight <= 0) continue;
        const cell = cy * w + cx;
        const px = Math.round(ax + (offsets[cell * 2] as number) * k);
        const py = Math.round(ay + (offsets[cell * 2 + 1] as number) * k);
        if (px < 0 || py < 0 || px >= around.width || py >= around.height || inHole(px, py))
          continue;
        const s = (py * around.width + px) * 4;
        if (!full[s + 3]) continue;
        total += weight;
        for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (full[s + c] as number) * weight;
      }
      if (total <= 0) continue;
      picked[y * area.width + x] = 1;
      for (let c = 0; c < 3; c++) out[o + c] = (sum[c] as number) / total;
      out[o + 3] = 255;
    }
  }
  fillGaps(out, hole, picked, area);
  const here = out.slice();
  for (let i = 0; i < hole.length; i++) {
    if (hole[i]) continue;
    const x = (i % area.width) + area.x - around.x;
    const y = Math.floor(i / area.width) + area.y - around.y;
    for (let c = 0; c < 4; c++) here[i * 4 + c] = full[(y * around.width + x) * 4 + c] as number;
  }
  // Along the rim the filled part should continue what lies outside it, not only touch it.
  return seam(here, hole, area, full, around, offsets, w, k);
}

/** Pixels whose source fell outside take the mean of their neighbours. */
function fillGaps(out: Uint8ClampedArray, hole: Uint8Array, picked: Uint8Array, area: Rect) {
  for (let i = 0; i < hole.length; i++) {
    if (!hole[i] || picked[i]) continue;
    const x = i % area.width;
    const y = (i - x) / area.width;
    for (let r = 1; r < 64; r++) {
      let n = 0;
      const sum = [0, 0, 0];
      for (const [dx, dy] of [
        [-r, 0],
        [r, 0],
        [0, -r],
        [0, r],
      ] as const) {
        const px = x + dx;
        const py = y + dy;
        if (px < 0 || py < 0 || px >= area.width || py >= area.height) continue;
        const j = py * area.width + px;
        if (hole[j] && !picked[j]) continue;
        n++;
        for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (out[j * 4 + c] as number);
      }
      if (!n) continue;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = (sum[c] as number) / n;
      out[i * 4 + 3] = 255;
      break;
    }
  }
}

/**
 * Just outside the hole, the difference between the real pixel and what the nearest patch would
 * have put there is the step seen at the rim. Spread over the inside, it disappears.
 */
function seam(
  px: Uint8ClampedArray,
  hole: Uint8Array,
  area: Rect,
  full: Uint8ClampedArray,
  around: Rect,
  offsets: Float32Array,
  w: number,
  k: number,
): Uint8ClampedArray {
  const { width, height } = area;
  const step = Math.max(1, Math.ceil(Math.max(width, height) / 300));
  const gw = Math.ceil(width / step);
  const gh = Math.ceil(height / step);
  const sheet = new Float32Array(gw * gh * 3);
  const count = new Float32Array(gw * gh);
  const known = new Uint8Array(gw * gh);
  const limit = (v: number) => Math.max(-40, Math.min(40, v));
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (hole[i]) continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const j = i + dx + dy * width;
        if (!hole[j]) continue;
        const cell =
          Math.floor((y + dy + area.y - around.y) / k) * w +
          Math.floor((x + dx + area.x - around.x) / k);
        const sx = Math.round(x + area.x - around.x + (offsets[cell * 2] ?? 0) * k);
        const sy = Math.round(y + area.y - around.y + (offsets[cell * 2 + 1] ?? 0) * k);
        if (sx < 0 || sy < 0 || sx >= around.width || sy >= around.height) continue;
        const s = (sy * around.width + sx) * 4;
        const o = Math.floor((y + dy) / step) * gw + Math.floor((x + dx) / step);
        count[o] = (count[o] as number) + 1;
        for (let c = 0; c < 3; c++) {
          sheet[o * 3 + c] =
            (sheet[o * 3 + c] as number) +
            limit((px[i * 4 + c] as number) - (full[s + c] as number));
        }
      }
    }
  }
  let any = false;
  for (let i = 0; i < known.length; i++) {
    const n = count[i] as number;
    if (!n) continue;
    any = true;
    known[i] = 1;
    for (let c = 0; c < 3; c++) sheet[i * 3 + c] = (sheet[i * 3 + c] as number) / n;
  }
  if (!any) return px;
  membrane(sheet, known, gw, gh, 3);
  for (let i = 0; i < hole.length; i++) {
    if (!hole[i]) continue;
    const x = i % width;
    const o = Math.floor((i - x) / width / step) * gw + Math.floor(x / step);
    for (let c = 0; c < 3; c++)
      px[i * 4 + c] = (px[i * 4 + c] as number) + (sheet[o * 3 + c] as number);
  }
  return px;
}

/** For every cell of the hole, how far away the cell it was copied from lies. */
function patches(
  rgb: Float32Array,
  state: Uint8Array,
  w: number,
  h: number,
  signal?: { aborted: boolean },
): Float32Array {
  const offsets = new Float32Array(w * h * 2);
  const trust = Float32Array.from(state, (s) => (s ? 1 : 0));
  let left = 0;
  for (const s of state) if (!s) left++;
  // Places whose whole patch is original.
  const good: number[] = [];
  const bad = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += state[y * w + x] ? 0 : 1;
      bad[(y + 1) * (w + 1) + x + 1] = (bad[y * (w + 1) + x + 1] as number) + row;
    }
  }
  let half = HALF;
  for (; half > 0 && !good.length; half--) {
    for (let y = half; y < h - half; y++) {
      for (let x = half; x < w - half; x++) {
        const [a, b, c, d] = [
          bad[(y + half + 1) * (w + 1) + x + half + 1],
          bad[(y - half) * (w + 1) + x + half + 1],
          bad[(y + half + 1) * (w + 1) + x - half],
          bad[(y - half) * (w + 1) + x - half],
        ] as [number, number, number, number];
        if (a - b - c + d === 0) good.push(y * w + x);
      }
    }
    if (good.length) break;
  }
  if (!good.length) return offsets;
  const near: [number, number][] = [];
  for (let y = -half; y <= half; y++) for (let x = -half; x <= half; x++) near.push([x, y]);
  // From the middle outwards, so that a bad match is noticed early.
  near.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  const grey = (i: number) =>
    ((rgb[i * 3] as number) + (rgb[i * 3 + 1] as number) + (rgb[i * 3 + 2] as number)) / 3;
  const isOpen = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !state[y * w + x];

  while (left > 0 && !signal?.aborted) {
    let best = -1;
    let at = -1;
    let edges: [number, number] = [0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (state[i]) continue;
        const rim =
          (x > 0 && state[i - 1]) ||
          (x < w - 1 && state[i + 1]) ||
          (y > 0 && state[i - w]) ||
          (y < h - 1 && state[i + w]);
        if (!rim) continue;
        let sure = 0;
        for (const [dx, dy] of near) {
          const px = x + dx;
          const py = y + dy;
          if (px >= 0 && py >= 0 && px < w && py < h) sure += trust[py * w + px] as number;
        }
        // Outlines that run into the hole are continued first.
        const nx = (isOpen(x + 1, y) ? 1 : 0) - (isOpen(x - 1, y) ? 1 : 0);
        const ny = (isOpen(x, y + 1) ? 1 : 0) - (isOpen(x, y - 1) ? 1 : 0);
        const length = Math.hypot(nx, ny) || 1;
        const ax = x - Math.round((nx / length) * 2);
        const ay = y - Math.round((ny / length) * 2);
        let data = 0;
        if (ax > 0 && ay > 0 && ax < w - 1 && ay < h - 1) {
          const c = ay * w + ax;
          if (state[c - 1] && state[c + 1] && state[c - w] && state[c + w]) {
            const gx = (grey(c + 1) - grey(c - 1)) / 2;
            const gy = (grey(c + w) - grey(c - w)) / 2;
            data = Math.abs((-gy * nx + gx * ny) / length) / 255;
          }
        }
        const rank = (sure / near.length) * (data + 0.002);
        if (rank > best) {
          best = rank;
          at = i;
          edges = [x, y];
        }
      }
    }
    if (at < 0) break;
    const [tx, ty] = edges;
    const known: [number, number, number, number][] = [];
    for (const [dx, dy] of near) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      if (state[i]) {
        known.push([
          dy * w + dx,
          rgb[i * 3] as number,
          rgb[i * 3 + 1] as number,
          rgb[i * 3 + 2] as number,
        ]);
      }
    }
    let least = Number.POSITIVE_INFINITY;
    let from = good[0] as number;
    const score = (c: number) => {
      // A little in favour of what is near, so that light and focus match.
      let sum = Math.hypot((c % w) - tx, Math.floor(c / w) - ty) * known.length * 0.15;
      for (const [o, r, g, b] of known) {
        const j = (c + o) * 3;
        sum +=
          ((rgb[j] as number) - r) ** 2 +
          ((rgb[j + 1] as number) - g) ** 2 +
          ((rgb[j + 2] as number) - b) ** 2;
        if (sum >= least) return;
      }
      least = sum;
      from = c;
    };
    const stride = good.length > 6000 ? 3 : 1;
    for (let i = (tx + ty) % stride; i < good.length; i += stride) score(good[i] as number);
    if (stride > 1) {
      const middle = from;
      const mx = middle % w;
      const my = Math.floor(middle / w);
      for (let y = Math.max(half, my - 2); y <= Math.min(h - half - 1, my + 2); y++) {
        for (let x = Math.max(half, mx - 2); x <= Math.min(w - half - 1, mx + 2); x++) {
          const [a, b, c, d] = [
            bad[(y + half + 1) * (w + 1) + x + half + 1],
            bad[(y - half) * (w + 1) + x + half + 1],
            bad[(y + half + 1) * (w + 1) + x - half],
            bad[(y - half) * (w + 1) + x - half],
          ] as [number, number, number, number];
          if (a - b - c + d === 0) score(y * w + x);
        }
      }
    }
    const fx = from % w;
    const fy = Math.floor(from / w);
    const confidence = trust[at] as number;
    let sure = 0;
    for (const [dx, dy] of near) {
      const x = tx + dx;
      const y = ty + dy;
      if (x >= 0 && y >= 0 && x < w && y < h) sure += trust[y * w + x] as number;
    }
    for (const [dx, dy] of near) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = y * w + x;
      if (state[i]) continue;
      const s = (fy + dy) * w + fx + dx;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = rgb[s * 3 + c] as number;
      offsets[i * 2] = fx - tx;
      offsets[i * 2 + 1] = fy - ty;
      state[i] = 2;
      trust[i] = Math.max(confidence, sure / near.length);
      left--;
    }
  }
  return offsets;
}
