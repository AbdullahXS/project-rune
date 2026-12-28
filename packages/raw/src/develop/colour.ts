/** Colour spaces, and what the temperature of light means for a camera. */
import type { ColourInfo } from "../photo.ts";

/** Three by three, row by row. */
export type Matrix = readonly number[];
export type Triple = [number, number, number];

export const times = (a: Matrix, b: Matrix): number[] => {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  return out;
};
export const apply = (m: Matrix, [x, y, z]: readonly number[]): Triple => [
  m[0]! * x! + m[1]! * y! + m[2]! * z!,
  m[3]! * x! + m[4]! * y! + m[5]! * z!,
  m[6]! * x! + m[7]! * y! + m[8]! * z!,
];
export const diagonal = (a: number, b: number, c: number): number[] => [a, 0, 0, 0, b, 0, 0, 0, c];
export function inverse(m: Matrix): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-9)) return diagonal(1, 1, 1);
  return [
    A,
    c * h - b * i,
    b * f - c * e,
    B,
    a * i - c * g,
    c * d - a * f,
    C,
    b * g - a * h,
    a * e - b * d,
  ].map((v) => v / det);
}

/** Lights as XYZ with Y = 1. */
export const D50: Triple = [0.9642, 1, 0.8249];
export const D65: Triple = [0.9505, 1, 1.0888];

/** Bradford: how white under one light becomes white under another. */
export function adapt(from: Triple, to: Triple): number[] {
  const cone = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
  const a = apply(cone, from);
  const b = apply(cone, to);
  return times(inverse(cone), times(diagonal(b[0] / a[0], b[1] / a[1], b[2] / a[2]), cone));
}

/** Linear colour to XYZ under D65. */
const P3 = [
  0.4865709, 0.2656677, 0.1982173, 0.2289746, 0.6917385, 0.0792869, 0, 0.0451134, 1.0439444,
];
const SRGB = [
  0.4123908, 0.3575843, 0.1804808, 0.212639, 0.7151687, 0.0721923, 0.0193308, 0.1191948, 0.9505322,
];
/** The space colours are worked on in: wide enough that no camera colour is cut off early. */
const REC2020 = [
  0.6369581, 0.1446169, 0.168881, 0.2627002, 0.6779981, 0.0593017, 0, 0.0280727, 1.0609851,
];

export type OutputSpace = "srgb" | "display-p3";
export const toXyz: Record<OutputSpace | "work", Matrix> = {
  srgb: SRGB,
  "display-p3": P3,
  work: REC2020,
};
export const workTo = (space: OutputSpace): number[] => times(inverse(toXyz[space]), REC2020);
/** Share of each working colour in lightness. */
export const WORK_LUMA: Triple = [0.2627002, 0.6779981, 0.0593017];

// ── the temperature of light ─────────────────────────────────────────────────
/** Where a glowing body of this heat lies, in CIE 1960 uv (Krystek 1985, within 9e-5). */
function planck(t: number): [number, number] {
  return [
    (0.860117757 + 1.54118254e-4 * t + 1.28641212e-7 * t * t) /
      (1 + 8.42420235e-4 * t + 7.08145163e-7 * t * t),
    (0.317398726 + 4.22806245e-5 * t + 4.20481691e-8 * t * t) /
      (1 - 2.89741816e-5 * t + 1.61456053e-7 * t * t),
  ];
}
/** Direction across the curve, towards green, of length 1. */
function across(t: number): [number, number] {
  const a = planck(t * 0.999);
  const b = planck(t * 1.001);
  const du = b[0] - a[0];
  const dv = b[1] - a[1];
  const l = Math.hypot(du, dv);
  return [-Math.abs(dv / l), Math.abs(du / l)];
}
export const WARMEST = 2000;
export const COOLEST = 25000;
/** One step of tint, as photographers know it from other programs. */
const TINT = 1 / 3000;

/** The light a setting stands for. Tint above 0 is greener light, so that the picture gains magenta. */
export function lightOf(kelvin: number, tint: number): Triple {
  const [u0, v0] = planck(kelvin);
  const [du, dv] = across(kelvin);
  const u = u0 + du * tint * TINT;
  const v = v0 + dv * tint * TINT;
  const d = 2 * u - 8 * v + 4;
  const x = (3 * u) / d;
  const y = (2 * v) / d;
  return [x / y, 1, (1 - x - y) / y];
}
export function settingOf([X, Y, Z]: Triple): { kelvin: number; tint: number } {
  const d = X + 15 * Y + 3 * Z;
  const u = (4 * X) / d;
  const v = (6 * Y) / d;
  // The nearest point of the curve, by halving on a scale even to the eye (1/T).
  const off = (m: number) => {
    const t = 1e6 / m;
    const p = planck(t);
    const a = planck(t * 0.999);
    const b = planck(t * 1.001);
    return (u - p[0]) * (b[0] - a[0]) + (v - p[1]) * (b[1] - a[1]);
  };
  let lo = 1e6 / COOLEST;
  let hi = 1e6 / WARMEST;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    // Hotter than here: a smaller 1/T.
    if (off(mid) > 0) hi = mid;
    else lo = mid;
  }
  const kelvin = 1e6 / ((lo + hi) / 2);
  const p = planck(kelvin);
  const n = across(kelvin);
  const tint = ((u - p[0]) * n[0] + (v - p[1]) * n[1]) / TINT;
  return { kelvin, tint };
}

// ── the camera ───────────────────────────────────────────────────────────────
/** Between two measured lights the matrices are mixed by 1/T, as DNG asks. */
function between(list: { kelvin: number; m: Matrix }[], kelvin: number): Matrix {
  const [a, b] = list;
  if (!a) return diagonal(1, 1, 1);
  if (!b || kelvin <= a.kelvin) return a.m;
  if (kelvin >= b.kelvin) return b.m;
  const g = (1 / kelvin - 1 / b.kelvin) / (1 / a.kelvin - 1 / b.kelvin);
  return a.m.map((v, i) => v * g + b.m[i]! * (1 - g));
}

export class CameraColour {
  private readonly info: ColourInfo;
  /** Whether the camera's own colours are known, or stood in for. */
  get guessed(): boolean {
    return this.info.guessed === true;
  }
  constructor(info: ColourInfo) {
    this.info = info;
  }
  private toCamera(kelvin: number): Matrix {
    return between(
      this.info.matrices.map((m) => ({ kelvin: m.kelvin, m: m.toCamera })),
      kelvin,
    );
  }
  /** Factors that make things grey that are lit by this light. Green 1. */
  balanceFor(kelvin: number, tint: number): Triple {
    const [r, g, b] = apply(this.toCamera(kelvin), lightOf(kelvin, tint));
    const safe = (v: number) => Math.min(20, Math.max(0.05, v));
    return r > 0 && g > 0 && b > 0 ? [safe(g / r), 1, safe(g / b)] : [1, 1, 1];
  }
  /** The light for which these factors are right. */
  settingFor(balance: Triple): { kelvin: number; tint: number } {
    const neutral: Triple = [1 / balance[0], 1 / balance[1], 1 / balance[2]];
    let out = { kelvin: 5500, tint: 0 };
    for (let i = 0; i < 30; i++) {
      const [X, Y, Z] = apply(inverse(this.toCamera(out.kelvin)), neutral);
      if (!(X > 0 && Y > 0 && Z > 0)) break;
      const next = settingOf([X / Y, 1, Z / Y]);
      const still = Math.abs(next.kelvin - out.kelvin) < 0.5;
      out = next;
      if (still) break;
    }
    return { kelvin: out.kelvin, tint: Math.max(-150, Math.min(150, out.tint)) };
  }
  /** From balanced camera colours to the working space, grey staying grey. */
  toWork(kelvin: number, tint: number): number[] {
    const { forward } = this.info;
    const fromD50 = times(inverse(REC2020), adapt(D50, D65));
    let m: number[];
    if (forward) {
      m = times(
        fromD50,
        between(
          forward.map((f) => ({ kelvin: f.kelvin, m: f.toXyz })),
          kelvin,
        ),
      );
    } else {
      const light = lightOf(kelvin, tint);
      const [r, g, b] = this.balanceFor(kelvin, tint);
      const scene = times(inverse(this.toCamera(kelvin)), diagonal(1 / r, 1 / g, 1 / b));
      m = times(fromD50, times(adapt(light, D50), scene));
    }
    // Rounding in matrices must not tint greys: each row adds up to exactly 1.
    for (let r = 0; r < 3; r++) {
      const sum = m[r * 3]! + m[r * 3 + 1]! + m[r * 3 + 2]!;
      if (Math.abs(sum) > 0.05) for (let c = 0; c < 3; c++) m[r * 3 + c] = m[r * 3 + c]! / sum;
    }
    return m;
  }
}
