/**
 * Finds where one recording of an event lies in another, by their sound.
 *
 * Correlating the raw samples of two hours is slow and fails where microphones differ. So in two
 * steps. First the changes of loudness, low and high apart, a hundred times a second: level and
 * colour of a microphone drop out, and one transform over both covers every possible shift at once.
 * A shift is judged by how unlikely its likeness is for the length the two then share, so that a
 * short chance overlap does not beat a long true one. Then, around that shift, a few loud stretches
 * of the samples themselves are compared with their spectrum flattened (generalised correlation
 * with phase weighting, Knapp and Carter), which is exact to a sample.
 */

const HOPS = 100;
/** Seconds two recordings must share. */
const SHARED = 2;
/** How far above chance a shift must stand to be believed. */
const SURE = 9;

/** In place, both parts; the length is a power of two. */
export function fft(re: Float64Array, im: Float64Array, back = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = ((back ? 2 : -2) * Math.PI) / size;
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const [wr, wi] = [Math.cos(angle * k), Math.sin(angle * k)];
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const tr = (re[b] as number) * wr - (im[b] as number) * wi;
        const ti = (re[b] as number) * wi + (im[b] as number) * wr;
        re[b] = (re[a] as number) - tr;
        im[b] = (im[a] as number) - ti;
        re[a] = (re[a] as number) + tr;
        im[a] = (im[a] as number) + ti;
      }
    }
  }
}

const power = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/** Σ a[i + lag] · b[i] for every lag, at index lag, negative ones counted from the end. */
function correlate(a: ArrayLike<number>, b: ArrayLike<number>, size: number, flatten = 0) {
  const [ar, ai, br, bi] = [0, 1, 2, 3].map(() => new Float64Array(size)) as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  ar.set(a);
  br.set(b);
  fft(ar, ai);
  fft(br, bi);
  for (let i = 0; i < size; i++) {
    const [p, q, r, s] = [ar[i] as number, ai[i] as number, br[i] as number, bi[i] as number];
    const [x, y] = [p * r + q * s, q * r - p * s];
    const by = flatten ? (Math.hypot(x, y) + 1e-9) ** -flatten : 1;
    ar[i] = x * by;
    ai[i] = y * by;
  }
  fft(ar, ai, true);
  return ar;
}

/** How the loudness changes from hop to hop, of the sound and of its quick part. */
function changes(samples: Float32Array, rate: number): [Float64Array, Float64Array] {
  const hop = rate / HOPS;
  const n = Math.max(0, Math.floor(samples.length / hop) - 1);
  return [false, true].map((quick) => {
    const energy = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const [from, to] = [Math.round(k * hop), Math.round((k + 2) * hop)];
      let sum = 0;
      for (let i = Math.max(1, from); i < to; i++) {
        const v = quick
          ? (samples[i] as number) - (samples[i - 1] as number)
          : (samples[i] as number);
        sum += v * v;
      }
      energy[k] = sum / (to - from);
    }
    // What is far quieter than usual is silence, whatever noise it holds.
    const floor = (Float64Array.from(energy).sort()[n >> 1] ?? 0) * 0.05 + 1e-12;
    const out = new Float64Array(n);
    for (let k = 1; k < n; k++) {
      out[k] =
        Math.log((energy[k] as number) + floor) - Math.log((energy[k - 1] as number) + floor);
    }
    let mean = 0;
    for (const v of out) mean += v / (n || 1);
    for (let k = 0; k < n; k++) out[k] = (out[k] as number) - mean;
    return out;
  }) as [Float64Array, Float64Array];
}

const running = (v: Float64Array) => {
  const out = new Float64Array(v.length + 1);
  for (let i = 0; i < v.length; i++) out[i + 1] = (out[i] as number) + (v[i] as number) ** 2;
  return out;
};

export interface Alignment {
  /** Seconds into the first recording at which the second begins; negative when before it. */
  seconds: number;
  /** How far above chance the match stands. */
  confidence: number;
  /** False when nothing in common could be told apart from chance. */
  found: boolean;
}

/** The coarse shift in hops, with how far it stands above chance. */
function coarse(a: [Float64Array, Float64Array], b: [Float64Array, Float64Array]) {
  const [na, nb] = [a[0].length, b[0].length];
  const need = Math.min(SHARED * HOPS, na, nb);
  if (need < HOPS / 2) return null;
  const size = power(na + nb);
  const bands = [0, 1].map((band) => {
    const [x, y] = [a[band] as Float64Array, b[band] as Float64Array];
    return { like: correlate(x, y, size), x: running(x), y: running(y) };
  });
  const scores = new Float64Array(na + nb);
  let [best, at] = [Number.NEGATIVE_INFINITY, 0];
  for (let lag = need - nb; lag <= na - need; lag++) {
    const [from, to] = [Math.max(0, -lag), Math.min(nb, na - lag)];
    let score = 0;
    for (const band of bands) {
      const left = (band.x[to + lag] as number) - (band.x[from + lag] as number);
      const right = (band.y[to] as number) - (band.y[from] as number);
      score += (band.like[(lag + size) % size] as number) / Math.sqrt(left * right + 1e-9);
    }
    score *= Math.sqrt(to - from) / Math.SQRT2;
    scores[lag + nb] = score;
    if (score > best) [best, at] = [score, lag];
  }
  // Chance is what the other shifts reach.
  let [sum, squares, count] = [0, 0, 0];
  for (let lag = need - nb; lag <= na - need; lag++) {
    if (Math.abs(lag - at) < HOPS / 2) continue;
    const v = scores[lag + nb] as number;
    sum += v;
    squares += v * v;
    count++;
  }
  const mean = count ? sum / count : 0;
  const spread = count ? Math.sqrt(Math.max(0, squares / count - mean * mean)) : 1;
  return { lag: at, confidence: (best - mean) / (spread || 1) };
}

/** The shift to the sample, from stretches of the samples around the coarse one. */
function fine(a: Float32Array, b: Float32Array, rate: number, lag: number): number {
  const reach = Math.round(rate * 0.03);
  const from = Math.max(0, -lag);
  const to = Math.min(b.length, a.length - lag);
  const length = Math.min(power(rate * 2), to - from);
  if (length < rate / 2) return lag;
  // The loudest of evenly spread places: silence says nothing.
  const count = Math.max(1, Math.min(16, Math.floor((to - from) / length)));
  const places = Array.from({ length: count }, (_, i) => {
    const at = from + Math.floor(((to - from - length) * i) / Math.max(1, count - 1));
    let sum = 0;
    for (let k = at; k < at + length; k += 4) sum += (b[k] as number) ** 2;
    return { at, sum };
  })
    .sort((p, q) => q.sum - p.sum)
    .slice(0, 5);
  const found: number[] = [];
  const size = power(length + reach * 4);
  for (const { at } of places) {
    const piece = b.subarray(at, at + length);
    const around = new Float64Array(length + reach * 2);
    for (let i = 0; i < around.length; i++) around[i] = a[at + lag - reach + i] ?? 0;
    const like = correlate(around, piece, size, 0.7);
    let [best, shift] = [Number.NEGATIVE_INFINITY, reach];
    for (let k = 0; k <= reach * 2; k++) {
      if ((like[k] as number) > best) [best, shift] = [like[k] as number, k];
    }
    if (shift > 0 && shift < reach * 2) found.push(lag + shift - reach);
  }
  found.sort((p, q) => p - q);
  return found[found.length >> 1] ?? lag;
}

/** Both at the same rate; 16 000 is plenty. */
export function alignSound(a: Float32Array, b: Float32Array, rate: number): Alignment {
  const rough = coarse(changes(a, rate), changes(b, rate));
  if (!rough) return { seconds: 0, confidence: 0, found: false };
  const lag = Math.round((rough.lag * rate) / HOPS);
  const found = rough.confidence >= SURE;
  return {
    seconds: (found ? fine(a, b, rate, lag) : lag) / rate,
    confidence: rough.confidence,
    found,
  };
}
