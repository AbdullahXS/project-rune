/**
 * How a picture would look in offset print. The colours that four inks can reach on a paper are
 * worked out from the sixteen ways to overlay full inks (Neugebauer, with the correction of Yule
 * and Nielsen for light that spreads in the paper).
 */
import {
  adapt,
  D50,
  D65,
  inverse,
  type Matrix,
  type OutputSpace,
  type Triple,
  times,
  toXyz,
} from "../develop/colour.ts";

export type Paper = "coated" | "uncoated";

/**
 * CIELAB of the overlays, counted with cyan 1, magenta 2, yellow 4 and black 8. Measured by Fogra
 * for ISO 12647-2:2013 (FOGRA51 and FOGRA52, May 2015).
 */
const OVERLAYS: Record<Paper, readonly Triple[]> = {
  coated: [
    [95, 1.5, -6],
    [56.12, -34.9, -52.52],
    [48.06, 75.29, -5.18],
    [24.74, 21.12, -47.45],
    [88.94, -4.04, 92.37],
    [49.45, -65.93, 24.34],
    [47.99, 69.33, 45.87],
    [23.26, -1.43, -1.68],
    [16, 0.07, -0.33],
    [12.18, -3.46, -6.2],
    [13.3, 8.89, 4.27],
    [11.43, 5.76, 0.01],
    [15.37, -3.2, 6.36],
    [12.95, -8.05, 3.02],
    [14.07, 3.45, 7.04],
    [12.71, 0.53, 4.89],
  ],
  uncoated: [
    [93.5, 2.5, -10],
    [58.7, -22.35, -48.12],
    [54.54, 60.07, -4.3],
    [38.47, 9.76, -31.96],
    [87.66, -2.65, 72.38],
    [51.97, -41.41, 11.25],
    [52.59, 55.96, 25.52],
    [34.61, 0.58, -4.25],
    [32.69, 1.24, 0.11],
    [30.08, -1.53, -3.38],
    [29.84, 7.72, 2.31],
    [27.93, 3.85, -0.23],
    [32.62, -1.23, 6.32],
    [29.26, -3.87, 1.98],
    [28.21, 4.77, 4.26],
    [26.36, 1.5, 1.35],
  ],
};
const SPREAD = 2;

const bent = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 3132 + 4 / 29);
const straight = (f: number) => (f > 6 / 29 ? f ** 3 : ((f - 4 / 29) * 3132) / 24389);
/** Relative to white: 1, 1, 1 is white. */
export const labOf = (x: number, y: number, z: number): Triple => {
  const [a, b, c] = [bent(x), bent(y), bent(z)];
  return [116 * b - 16, 500 * (a - b), 200 * (b - c)];
};
const xyzOf = ([l, a, b]: Triple): Triple => {
  const y = (l + 16) / 116;
  return [straight(y + a / 500), straight(y), straight(y - b / 200)];
};

const HUES = 72;
const LEVELS = 64;

/** The strongest colour that can be printed for each hue and lightness, relative to the paper. */
export class PrintRange {
  readonly paper: Triple;
  /** Light of the darkest overlay. */
  readonly black: number;
  private readonly most = new Float32Array(HUES * LEVELS).fill(-1);

  constructor(paper: Paper) {
    this.paper = xyzOf(OVERLAYS[paper][0]!);
    const light = OVERLAYS[paper].map(
      (lab) => xyzOf(lab).map((v, i) => (v / this.paper[i]!) ** (1 / SPREAD)) as Triple,
    );
    this.black = Math.min(...light.map((v) => v[1])) ** SPREAD;
    const put = (c: number, m: number, y: number, k: number) => {
      const sum: Triple = [0, 0, 0];
      for (let i = 0; i < 16; i++) {
        const share =
          (i & 1 ? c : 1 - c) * (i & 2 ? m : 1 - m) * (i & 4 ? y : 1 - y) * (i & 8 ? k : 1 - k);
        for (let q = 0; q < 3; q++) sum[q] = sum[q]! + share * light[i]![q]!;
      }
      const [L, a, b] = labOf(sum[0] ** SPREAD, sum[1] ** SPREAD, sum[2] ** SPREAD);
      const h = Math.round(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * HUES) % HUES;
      const at =
        h * LEVELS + Math.min(LEVELS - 1, Math.max(0, Math.round((L / 100) * (LEVELS - 1))));
      this.most[at] = Math.max(this.most[at]!, Math.hypot(a, b));
    };
    // The strongest colours lie where one ink is missing, or, without black, where one is full.
    const n = 48;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const [u, v] = [i / n, j / n];
        for (const [c, m, y] of [
          [0, u, v],
          [u, 0, v],
          [u, v, 0],
        ] as const) {
          for (let k = 0; k <= 24; k++) put(c, m, y, k / 24);
        }
        put(1, u, v, 0);
        put(u, 1, v, 0);
        put(u, v, 1, 0);
      }
    }
    this.fill();
  }

  /** Steps that nothing fell into lie between their neighbours; beyond the ends there is nothing. */
  private fill(): void {
    for (let h = 0; h < HUES; h++) {
      const row = this.most.subarray(h * LEVELS, (h + 1) * LEVELS);
      let last = -1;
      for (let i = 0; i < LEVELS; i++) {
        if (row[i]! < 0) continue;
        for (let k = last + 1; last >= 0 && k < i; k++) {
          row[k] = row[last]! + ((row[i]! - row[last]!) * (k - last)) / (i - last);
        }
        last = i;
      }
      row.forEach((v, i) => {
        if (v < 0) row[i] = 0;
      });
    }
  }

  /** `h` in turns. */
  chroma(L: number, h: number): number {
    const x = (((h % 1) + 1) % 1) * HUES;
    const y = Math.min(LEVELS - 1.001, Math.max(0, (L / 100) * (LEVELS - 1)));
    const [x0, y0] = [Math.floor(x) % HUES, Math.floor(y)];
    const [u, v] = [x - Math.floor(x), y - y0];
    const x1 = (x0 + 1) % HUES;
    const at = (i: number, j: number) => this.most[i * LEVELS + j]!;
    return (
      (at(x0, y0) * (1 - v) + at(x0, y0 + 1) * v) * (1 - u) +
      (at(x1, y0) * (1 - v) + at(x1, y0 + 1) * v) * u
    );
  }

  /** The nearest colour of the same hue that can be printed, and how far away it is. */
  nearest([L, a, b]: Triple): { lab: Triple; away: number } {
    const C = Math.hypot(a, b);
    const h = Math.atan2(b, a) / (2 * Math.PI);
    if (C <= this.chroma(L, h)) return { lab: [L, a, b], away: 0 };
    let best = Number.POSITIVE_INFINITY;
    let [l, c] = [L, 0];
    for (let d = -40; d <= 40; d += 0.5) {
      const to = L + d;
      if (to < 0 || to > 100) continue;
      const most = Math.min(C, this.chroma(to, h));
      const away = d * d + (C - most) ** 2;
      if (away < best) [best, l, c] = [away, to, most];
    }
    return { lab: [l, (a * c) / C, (b * c) / C], away: Math.sqrt(best) };
  }
}

const toLight = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toCode = (v: number) => {
  const x = Math.min(1, Math.max(0, v));
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
};
const through = (m: Matrix, [x, y, z]: Triple): Triple => [
  m[0]! * x + m[1]! * y + m[2]! * z,
  m[3]! * x + m[4]! * y + m[5]! * z,
  m[6]! * x + m[7]! * y + m[8]! * z,
];

const N = 33;
/** Distances below this cannot be told apart side by side. */
const SEEN = 3;

/** What a colour becomes in print, 0 to 255, and how far away that is in steps of Lab. */
export type PrintLook = (r: number, g: number, b: number) => { rgb: Triple; away: number };

/** The look of a paper that was measured, without a profile. */
export function paperLook(paper: Paper, asPaper: boolean, space: OutputSpace = "srgb"): PrintLook {
  const range = new PrintRange(paper);
  const into = times(adapt(D65, D50), toXyz[space]);
  const out = inverse(into);
  const { black } = range;
  return (r, g, b) => {
    const light = [r, g, b].map((v) => toLight(v / 255)) as Triple;
    // The darkest and the lightest go to the darkest and the lightest of the print.
    const seen = through(into, light).map((v, q) => (v / D50[q]!) * (1 - black) + black);
    const { lab, away } = range.nearest(labOf(seen[0]!, seen[1]!, seen[2]!));
    const shown = xyzOf(lab).map(
      (v, q) => D50[q]! * (asPaper ? v * range.paper[q]! : (v - black) / (1 - black)),
    ) as Triple;
    return { rgb: through(out, shown).map((v) => toCode(v) * 255) as Triple, away };
  };
}

/** Changes finished pixels into what the print would show. */
export class ProofTable {
  /** So many slices have to be filled before it is used. */
  static readonly SLICES = N;
  private readonly table = new Float32Array(N * N * N * 4);
  private readonly mark: number;

  /** `mark`: what is at least so far away becomes grey. */
  constructor(mark: number | null) {
    this.mark = mark ?? Number.POSITIVE_INFINITY;
  }

  /** In slices, so that a slow look does not hold up the screen. */
  fill(look: PrintLook, r: number): void {
    const step = 255 / (N - 1);
    for (let g = 0, i = r * N * N * 4; g < N; g++) {
      for (let b = 0; b < N; b++, i += 4) {
        const { rgb, away } = look(r * step, g * step, b * step);
        this.table.set([...rgb, away], i);
      }
    }
  }

  /** Gives back how many pixels were marked. */
  run(pixels: Uint8ClampedArray): number {
    let marked = 0;
    const t = this.table;
    const step = [N * N * 4, N * 4, 4] as const;
    for (let i = 0; i < pixels.length; i += 4) {
      let at = 0;
      const part: Triple = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const x = (pixels[i + c]! / 255) * (N - 1);
        const low = Math.min(N - 2, Math.floor(x));
        part[c] = x - low;
        at += low * step[c]!;
      }
      // Along the edges of a tetrahedron, largest part first: greys stay on the diagonal.
      const first = part[0] >= part[1] ? (part[0] >= part[2] ? 0 : 2) : part[1] >= part[2] ? 1 : 2;
      const last = part[0] < part[1] ? (part[0] < part[2] ? 0 : 2) : part[1] < part[2] ? 1 : 2;
      const [f, l, m] = first === last ? [0, 2, 1] : [first, last, 3 - first - last];
      const [a, b] = [at + step[f]!, at + step[f]! + step[m]!];
      const d = b + step[l]!;
      const [w0, w1, w2, w3] = [1 - part[f]!, part[f]! - part[m]!, part[m]! - part[l]!, part[l]!];
      const mix = (q: number) => t[at + q]! * w0 + t[a + q]! * w1 + t[b + q]! * w2 + t[d + q]! * w3;
      if (mix(3) > this.mark) {
        marked++;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 128;
        continue;
      }
      const [red, green, blue] = [mix(0), mix(1), mix(2)];
      pixels[i] = red;
      pixels[i + 1] = green;
      pixels[i + 2] = blue;
    }
    return marked;
  }
}

/** The proof of a developed photo. */
export class PrintProof extends ProofTable {
  constructor(space: OutputSpace, paper: Paper, asPaper: boolean, mark: boolean) {
    super(mark ? SEEN : null);
    const look = paperLook(paper, asPaper, space);
    for (let r = 0; r < N; r++) this.fill(look, r);
  }
}
