/**
 * Finds the main thing in a picture without a trained model: what differs in colour from the
 * picture's rim and lies towards the middle, cut out along edges with a minimum cut (Boykov and
 * Jolly, 2001). Works on a small copy; `refine` then follows the edge at full size.
 */

/** Minimum cut on a grid, by Dinic's method. Returns 1 for pixels on the side of the source. */
export function minCut(
  width: number,
  height: number,
  source: Float32Array,
  sink: Float32Array,
  link: (a: number, b: number, far: boolean) => number,
): Uint8Array {
  const n = width * height;
  // Eight neighbours; the opposite of direction d is d ^ 1.
  const DX = [1, -1, 0, 0, 1, -1, 1, -1];
  const DY = [0, 0, 1, -1, 1, -1, -1, 1];
  const step = DX.map((dx, d) => dx + (DY[d] as number) * width);
  const cap = new Float32Array(n * 8);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      for (let d = 0; d < 8; d++) {
        const nx = x + (DX[d] as number);
        const ny = y + (DY[d] as number);
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        cap[i * 8 + d] = link(i, i + (step[d] as number), d > 3);
      }
    }
  }
  // What a pixel gets from the source and can give to the sink; both at once cancels out.
  const give = new Float32Array(n);
  const take = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const both = Math.min(source[i] as number, sink[i] as number);
    give[i] = (source[i] as number) - both;
    take[i] = (sink[i] as number) - both;
  }
  const level = new Int32Array(n);
  const next = new Uint8Array(n);
  const queue = new Int32Array(n);
  const path = new Int32Array(n);
  const search = () => {
    level.fill(-1);
    let head = 0;
    let tail = 0;
    let found = false;
    for (let i = 0; i < n; i++) {
      if ((give[i] as number) > 1e-6) {
        level[i] = 0;
        queue[tail++] = i;
      }
    }
    while (head < tail) {
      const i = queue[head++] as number;
      if ((take[i] as number) > 1e-6) found = true;
      for (let d = 0; d < 8; d++) {
        if ((cap[i * 8 + d] as number) <= 1e-6) continue;
        const j = i + (step[d] as number);
        if ((level[j] as number) >= 0) continue;
        level[j] = (level[i] as number) + 1;
        queue[tail++] = j;
      }
    }
    return found;
  };
  for (let round = 0; round < 400 && search(); round++) {
    next.fill(0);
    for (let s = 0; s < n; s++) {
      while ((give[s] as number) > 1e-6 && level[s] === 0) {
        // Walk towards the sink, remembering the way.
        let length = 0;
        let i = s;
        let stuck = false;
        while ((take[i] as number) <= 1e-6) {
          let moved = false;
          for (; (next[i] as number) < 8; next[i] = (next[i] as number) + 1) {
            const d = next[i] as number;
            if ((cap[i * 8 + d] as number) <= 1e-6) continue;
            const j = i + (step[d] as number);
            if (level[j] !== (level[i] as number) + 1) continue;
            path[length++] = i * 8 + d;
            i = j;
            moved = true;
            break;
          }
          if (moved) continue;
          if (!length) {
            stuck = true;
            break;
          }
          level[i] = -2;
          i = (path[--length] as number) >> 3;
          next[i] = (next[i] as number) + 1;
        }
        if (stuck) break;
        let flow = Math.min(give[s] as number, take[i] as number);
        for (let k = 0; k < length; k++) flow = Math.min(flow, cap[path[k] as number] as number);
        give[s] = (give[s] as number) - flow;
        take[i] = (take[i] as number) - flow;
        for (let k = 0; k < length; k++) {
          const arc = path[k] as number;
          cap[arc] = (cap[arc] as number) - flow;
          const back = ((arc >> 3) + (step[arc & 7] as number)) * 8 + ((arc & 7) ^ 1);
          cap[back] = (cap[back] as number) + flow;
        }
      }
    }
  }
  search();
  return Uint8Array.from(level, (l) => (l >= 0 ? 1 : 0));
}

type Colour = [number, number, number];

/** The few colours that describe many, by k-means from evenly spread starts. */
function clusters(pixels: Colour[], count: number): Colour[] {
  if (!pixels.length) return [];
  const sorted = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  let centres = Array.from(
    { length: count },
    (_, i) => sorted[Math.floor(((i + 0.5) / count) * sorted.length)] as Colour,
  );
  for (let round = 0; round < 8; round++) {
    const sums = centres.map(() => [0, 0, 0, 0] as [number, number, number, number]);
    for (const p of pixels) {
      let best = 0;
      let least = Number.POSITIVE_INFINITY;
      for (const [k, c] of centres.entries()) {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < least) {
          least = d;
          best = k;
        }
      }
      const s = sums[best] as [number, number, number, number];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    centres = centres.map((c, k) => {
      const [r, g, b, n] = sums[k] as [number, number, number, number];
      return n ? [r / n, g / n, b / n] : c;
    });
  }
  return centres;
}

const BINS = 12;
/** How common each colour is, with neighbours helping, so that unseen shades are not impossible. */
function histogram(rgb: Float32Array, weight: (i: number) => number): Float32Array {
  const counts = new Float32Array(BINS ** 3);
  for (let i = 0; i < rgb.length / 3; i++) {
    const w = weight(i);
    if (w) {
      const k = binOf(rgb, i);
      counts[k] = (counts[k] as number) + w;
    }
  }
  const spread = (from: Float32Array, stride: number) => {
    const out = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      const at = Math.floor(i / stride) % BINS;
      const a = at > 0 ? (from[i - stride] as number) : 0;
      const b = at < BINS - 1 ? (from[i + stride] as number) : 0;
      out[i] = (from[i] as number) * 0.6 + (a + b) * 0.2;
    }
    return out;
  };
  const out = spread(spread(spread(counts, 1), BINS), BINS * BINS);
  const total = out.reduce((s, v) => s + v, 0) || 1;
  return out.map((v) => v / total + 1e-5);
}
const binOf = (rgb: Float32Array, i: number) => {
  const q = (c: number) => Math.min(BINS - 1, Math.floor((rgb[i * 3 + c] as number) * BINS));
  return (q(0) * BINS + q(1)) * BINS + q(2);
};

/**
 * `within`: only look there (1 where allowed), such as a rough selection drawn around the subject.
 * Returns 255 for the subject, 0 elsewhere.
 */
export function findSubject(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  within?: Uint8Array,
): Uint8ClampedArray {
  const n = width * height;
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (rgba[i * 4 + c] as number) / 255;
  }
  const colour = (i: number): Colour => [
    rgb[i * 3] as number,
    rgb[i * 3 + 1] as number,
    rgb[i * 3 + 2] as number,
  ];
  const allowed = (i: number) => !within || within[i] === 1;
  // The surroundings: the picture's rim, or everything outside the rough selection.
  const rim = Math.max(1, Math.round(Math.min(width, height) * 0.04));
  const around = (i: number) => {
    if (within) return !within[i];
    const x = i % width;
    const y = (i - x) / width;
    // The lower rim counts for less: people and things often stand on it.
    return x < rim || y < rim || x >= width - rim;
  };
  const ground: Colour[] = [];
  let [cx, cy, count] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    if (around(i)) ground.push(colour(i));
    if (allowed(i)) {
      cx += i % width;
      cy += Math.floor(i / width);
      count++;
    }
  }
  if (!count) return new Uint8ClampedArray(n);
  cx /= count;
  cy /= count;
  const spread = within ? 0.8 : 0.36;
  const centres = clusters(ground, 6);
  const score = new Float32Array(n);
  let most = 1e-6;
  for (let i = 0; i < n; i++) {
    if (!allowed(i)) continue;
    const p = colour(i);
    let least = centres.length ? Number.POSITIVE_INFINITY : 1;
    for (const c of centres) {
      least = Math.min(least, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
    }
    const dx = ((i % width) - cx) / (width * spread);
    const dy = (Math.floor(i / width) - cy) / (height * spread);
    score[i] = least * Math.exp(-(dx * dx + dy * dy) / 2);
    most = Math.max(most, score[i] as number);
  }
  const cut = otsu(score, most);
  const front = histogram(rgb, (i) => ((score[i] as number) > cut ? (score[i] as number) : 0));
  const back = histogram(rgb, (i) =>
    around(i) ? 1 : allowed(i) && (score[i] as number) < cut * 0.5 ? 0.5 : 0,
  );
  let contrast = 0;
  let pairs = 0;
  const apart = (a: number, b: number) => {
    const p = colour(a);
    const q = colour(b);
    return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  };
  for (let i = 0; i + 1 < n; i += 3) {
    contrast += apart(i, i + 1);
    pairs++;
  }
  const beta = 1 / Math.max(1e-6, (2 * contrast) / pairs);
  const source = new Float32Array(n);
  const sink = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!allowed(i)) {
      sink[i] = 1e4;
      continue;
    }
    const k = binOf(rgb, i);
    const lean = Math.log((front[k] as number) / (back[k] as number));
    const place = ((score[i] as number) - cut) / most;
    const v = Math.max(-6, Math.min(6, lean)) + place * 4;
    if (v > 0) source[i] = v;
    else sink[i] = -v;
    if (!within && around(i)) sink[i] = (sink[i] as number) + 3;
  }
  const side = minCut(
    width,
    height,
    source,
    sink,
    (a, b, far) => (4 * Math.exp(-beta * apart(a, b)) + 0.4) * (far ? 0.707 : 1),
  );
  return tidyUp(side, width, height);
}

/** The value that parts the scores into two groups best (Otsu). */
function otsu(v: Float32Array, most: number): number {
  const counts = new Float64Array(64);
  for (const x of v) {
    const k = Math.min(63, Math.floor((x / most) * 64));
    counts[k] = (counts[k] as number) + 1;
  }
  let sum = 0;
  for (let k = 0; k < 64; k++) sum += k * (counts[k] as number);
  let [below, belowSum, best, at] = [0, 0, -1, 32];
  for (let k = 0; k < 64; k++) {
    below += counts[k] as number;
    belowSum += k * (counts[k] as number);
    const above = v.length - below;
    if (!below || !above) continue;
    const between = below * above * (belowSum / below - (sum - belowSum) / above) ** 2;
    if (between > best) {
      best = between;
      at = k;
    }
  }
  return ((at + 1) / 64) * most;
}

/** Keeps the large pieces and closes holes that are small beside them. */
function tidyUp(side: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const label = new Int32Array(side.length).fill(-1);
  const sizes: number[] = [];
  const rim: boolean[] = [];
  const stack: number[] = [];
  for (let s = 0; s < side.length; s++) {
    if ((label[s] as number) >= 0) continue;
    const id = sizes.length;
    sizes.push(0);
    rim.push(false);
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop() as number;
      sizes[id] = (sizes[id] as number) + 1;
      const x = i % width;
      const y = (i - x) / width;
      if (!x || !y || x === width - 1 || y === height - 1) rim[id] = true;
      for (const [ok, j] of [
        [x > 0, i - 1],
        [x < width - 1, i + 1],
        [y > 0, i - width],
        [y < height - 1, i + width],
      ] as const) {
        if (ok && (label[j] as number) < 0 && side[j] === side[s]) {
          label[j] = id;
          stack.push(j);
        }
      }
    }
  }
  let largest = 0;
  for (const [i, id] of label.entries())
    if (side[i]) largest = Math.max(largest, sizes[id] as number);
  return Uint8ClampedArray.from(side, (on, i) => {
    const id = label[i] as number;
    const size = sizes[id] as number;
    if (on) return size >= largest * 0.15 ? 255 : 0;
    return !rim[id] && size < largest * 0.03 ? 255 : 0;
  });
}
