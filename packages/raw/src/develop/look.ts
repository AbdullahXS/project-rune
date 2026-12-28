/** The last step for each pixel: camera colours in, colours for a screen out. */
import { HUES, type HueChange, type Settings } from "../settings.ts";
import {
  apply,
  type CameraColour,
  diagonal,
  type OutputSpace,
  type Triple,
  times,
  WORK_LUMA,
  workTo,
} from "./colour.ts";
import type { Planes } from "./demosaic.ts";
import { type Curve, encode, lift, type Surroundings, Tone } from "./tone.ts";

/** Middle of each range of hue, in degrees of OKLab. */
const MIDDLES = [27, 57, 100, 143, 195, 257, 305, 350];

/** Working colours to the cone answers of OKLab (Ottosson 2020), and those to its three numbers. */
const TO_CONES = times(
  [
    0.8189330101, 0.3618667424, -0.1288597137, 0.0329845436, 0.9293118715, 0.0361456387,
    0.0482003018, 0.2643662691, 0.633851707,
  ],
  [0.6369581, 0.1446169, 0.168881, 0.2627002, 0.6779981, 0.0593017, 0, 0.0280727, 1.0609851],
);
const LAB = [
  0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099, 0.0259040371,
  0.7827717662, -0.808675766,
];
const det = (m: readonly number[]) =>
  m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
  m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
  m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
function invert(m: readonly number[]): number[] {
  const d = det(m);
  const c = (a: number, b: number, e: number, f: number) => (m[a]! * m[b]! - m[e]! * m[f]!) / d;
  return [
    c(4, 8, 5, 7),
    c(2, 7, 1, 8),
    c(1, 5, 2, 4),
    c(5, 6, 3, 8),
    c(0, 8, 2, 6),
    c(2, 3, 0, 5),
    c(3, 7, 4, 6),
    c(1, 6, 0, 7),
    c(0, 4, 1, 3),
  ];
}
const FROM_LAB = invert(LAB);
const FROM_CONES = invert(TO_CONES);

/** For each degree of hue: turn, factor for colour, change of lightness. */
function hueTable(hues: Settings["hues"]): Float32Array | null {
  if (!hues) return null;
  const table = new Float32Array(361 * 3);
  const get = (i: number): HueChange => hues[HUES[i % 8]!] ?? { hue: 0, saturation: 0, light: 0 };
  for (let deg = 0; deg <= 360; deg++) {
    const d = deg % 360;
    let i = MIDDLES.findIndex((m) => m > d);
    if (i < 0) i = 8;
    const left = (i + 7) % 8;
    const from = MIDDLES[left]! - (i === 0 ? 360 : 0);
    const to = i === 8 ? MIDDLES[0]! + 360 : MIDDLES[i]!;
    const t = (d - from) / (to - from);
    const f = t * t * (3 - 2 * t);
    const [a, b] = [get(left), get(i % 8)];
    table[deg * 3] = ((a.hue * (1 - f) + b.hue * f) / 100) * 0.55;
    table[deg * 3 + 1] = (a.saturation * (1 - f) + b.saturation * f) / 100;
    table[deg * 3 + 2] = (a.light * (1 - f) + b.light * f) / 100;
  }
  return table;
}

const ENCODE = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) ENCODE[i] = encode((i / 4096) ** 2);
function stored(v: number): number {
  const p = Math.sqrt(v) * 4096;
  const i = Math.floor(p);
  return i >= 4096 ? 1 : ENCODE[i]! + (ENCODE[i + 1]! - ENCODE[i]!) * (p - i);
}

export interface Place {
  /** The rectangle of `rect` in a picture of `width` by `height`. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export class Look {
  private readonly toWork: number[];
  private readonly asShot: number[];
  private readonly out: number[];
  private readonly tone: Tone;
  private readonly hues: Float32Array | null;
  private readonly settings: Settings;
  private readonly around: Surroundings | null;

  constructor(
    settings: Settings,
    colour: CameraColour,
    balance: Triple,
    base: Curve | null,
    around: Surroundings | null,
    space: OutputSpace,
  ) {
    this.settings = settings;
    this.asShot = shotMatrix(colour, balance);
    this.toWork = matrixFor(settings, colour, balance);
    this.out = workTo(space);
    this.tone = new Tone(settings, base);
    this.hues = hueTable(settings.hues);
    this.around = settings.highlights || settings.shadows ? around : null;
  }

  /** Writes red, green, blue, opaque: bytes, or 16 bits a colour. */
  run(
    p: Planes,
    w: number,
    h: number,
    place: Place,
    to: Uint8ClampedArray | Uint8Array | Uint16Array,
  ): void {
    const m = this.toWork as unknown as [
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
    const o = this.out as unknown as typeof m;
    const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = m;
    const [o0, o1, o2, o3, o4, o5, o6, o7, o8] = o;
    const [l0, l1, l2] = WORK_LUMA;
    const shot = apply(transposed(this.asShot), WORK_LUMA);
    const { tone, hues, around, settings: s } = this;
    const { exposure, highlights, shadows } = s;
    const vibrance = s.vibrance / 100;
    const saturation = 1 + s.saturation / 100;
    const lab = hues || vibrance !== 0 || saturation !== 1;
    const full = to instanceof Uint16Array ? 65535 : 255;
    const c = TO_CONES;
    const L = LAB;
    const F = FROM_LAB;
    const C = FROM_CONES;
    for (let y = 0, i = 0; y < h; y++) {
      const v = (place.y + y + 0.5) / place.height;
      for (let x = 0; x < w; x++, i++) {
        const cr = p.r[i]!;
        const cg = p.g[i]!;
        const cb = p.b[i]!;
        let r = m0 * cr + m1 * cg + m2 * cb;
        let g = m3 * cr + m4 * cg + m5 * cb;
        let b = m6 * cr + m7 * cg + m8 * cb;
        if (r < 0) r = 0;
        if (g < 0) g = 0;
        if (b < 0) b = 0;
        if (around) {
          const light = shot[0] * cr + shot[1] * cg + shot[2] * cb;
          const stops = Math.log2(light > 1e-5 ? light : 1e-5);
          const z = around.at((place.x + x + 0.5) / place.width, v, stops) + exposure - tone.white;
          const f = 2 ** lift(z, highlights, shadows);
          r *= f;
          g *= f;
          b *= f;
        }
        // The brightest and darkest colour follow the curve, the one between keeps its place: so
        // the hue stays.
        const hi = r > g ? (r > b ? r : b) : g > b ? g : b;
        const lo = r < g ? (r < b ? r : b) : g < b ? g : b;
        const top = tone.at(hi);
        if (hi - lo < 1e-7) r = g = b = top;
        else {
          const low = tone.at(lo);
          const k = (top - low) / (hi - lo);
          r = low + (r - lo) * k;
          g = low + (g - lo) * k;
          b = low + (b - lo) * k;
        }
        if (lab) {
          const q0 = Math.cbrt(Math.max(0, c[0]! * r + c[1]! * g + c[2]! * b));
          const q1 = Math.cbrt(Math.max(0, c[3]! * r + c[4]! * g + c[5]! * b));
          const q2 = Math.cbrt(Math.max(0, c[6]! * r + c[7]! * g + c[8]! * b));
          let e = L[0]! * q0 + L[1]! * q1 + L[2]! * q2;
          let u = L[3]! * q0 + L[4]! * q1 + L[5]! * q2;
          let t = L[6]! * q0 + L[7]! * q1 + L[8]! * q2;
          const chroma = Math.hypot(u, t);
          // Vibrance acts most on pale colours; strong ones have little room left.
          let f = saturation * (1 + vibrance * Math.max(0, 1 - chroma / 0.26));
          if (hues && chroma > 1e-4) {
            let deg = (Math.atan2(t, u) * 180) / Math.PI;
            if (deg < 0) deg += 360;
            const k = Math.min(359, Math.floor(deg));
            const near = deg - k;
            const get = (n: number) => hues[k * 3 + n]! * (1 - near) + hues[k * 3 + 3 + n]! * near;
            // Near grey the hue is chance: changes fade out.
            const sure = Math.min(1, chroma / 0.04);
            f *= 1 + get(1) * sure;
            e *= 1 + get(2) * 0.35 * sure;
            const turn = get(0) * sure;
            const cos = Math.cos(turn);
            const sin = Math.sin(turn);
            [u, t] = [u * cos - t * sin, u * sin + t * cos];
          }
          u *= f;
          t *= f;
          const a0 = (F[0]! * e + F[1]! * u + F[2]! * t) ** 3;
          const a1 = (F[3]! * e + F[4]! * u + F[5]! * t) ** 3;
          const a2 = (F[6]! * e + F[7]! * u + F[8]! * t) ** 3;
          r = C[0]! * a0 + C[1]! * a1 + C[2]! * a2;
          g = C[3]! * a0 + C[4]! * a1 + C[5]! * a2;
          b = C[6]! * a0 + C[7]! * a1 + C[8]! * a2;
        }
        const grey = Math.min(1, l0 * r + l1 * g + l2 * b);
        let R = o0 * r + o1 * g + o2 * b;
        let G = o3 * r + o4 * g + o5 * b;
        let B = o6 * r + o7 * g + o8 * b;
        // A colour the space does not have comes in towards grey of its own brightness.
        let keep = 1;
        for (const q of [R, G, B]) {
          if (q > 1) keep = Math.min(keep, (1 - grey) / (q - grey));
          else if (q < 0) keep = Math.min(keep, grey / (grey - q));
        }
        if (keep < 1) {
          R = grey + (R - grey) * keep;
          G = grey + (G - grey) * keep;
          B = grey + (B - grey) * keep;
        }
        const k = i * 4;
        to[k] = stored(R > 0 ? R : 0) * full + (full === 255 ? 0 : 0.5);
        to[k + 1] = stored(G > 0 ? G : 0) * full + (full === 255 ? 0 : 0.5);
        to[k + 2] = stored(B > 0 ? B : 0) * full + (full === 255 ? 0 : 0.5);
        to[k + 3] = full;
      }
    }
  }
}

const transposed = (m: readonly number[]) =>
  [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]] as number[];

/** From colours balanced as shot to the working space, for the light the camera measured. */
export function shotMatrix(colour: CameraColour, balance: Triple): number[] {
  const { kelvin, tint } = colour.settingFor(balance);
  return colour.toWork(kelvin, tint);
}
/** The same for the light a person chose. */
export function matrixFor(s: Settings, colour: CameraColour, balance: Triple): number[] {
  const shot = colour.settingFor(balance);
  if (s.kelvin === undefined && s.tint === undefined) return colour.toWork(shot.kelvin, shot.tint);
  const kelvin = s.kelvin ?? shot.kelvin;
  const tint = s.tint ?? shot.tint;
  const own = colour.balanceFor(kelvin, tint);
  // Compared with what the matrix makes of the camera's balance, so that choosing the light the
  // camera measured changes nothing.
  const was = colour.balanceFor(shot.kelvin, shot.tint);
  const change = diagonal(own[0] / was[0], own[1] / was[1], own[2] / was[2]);
  return times(colour.toWork(kelvin, tint), change);
}
