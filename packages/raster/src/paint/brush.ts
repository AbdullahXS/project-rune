/** What a brush leaves behind: the shape of one dab and where dabs go along a stroke. */
import { z } from "zod";
import { speckle } from "../blend.ts";
import { BLEND_MODES } from "../model.ts";

export const TEXTURES = ["none", "paper", "canvas", "chalk", "grain"] as const;
export type Texture = (typeof TEXTURES)[number];
const share = z.number().min(0).max(1);

export const BrushSchema = z.strictObject({
  name: z.string().max(60),
  /** Across, in pixels. */
  size: z.number().min(1).max(2500),
  hardness: share,
  /** The most a single stroke covers. */
  opacity: share,
  /** What each dab adds. */
  flow: share,
  /** Between dabs, as a share of the size. */
  spacing: z.number().min(0.01).max(3),
  angle: z.number().min(-180).max(180),
  roundness: z.number().min(0.05).max(1),
  texture: z.enum(TEXTURES),
  textureDepth: share,
  /** How far dabs stray, as a share of the size. */
  scatter: z.number().min(0).max(4),
  count: z.number().int().min(1).max(8),
  sizeJitter: share,
  angleJitter: share,
  flowJitter: share,
  smoothing: share,
  pressureSize: z.boolean(),
  pressureOpacity: z.boolean(),
  /** The pen's lean flattens and turns the dab. */
  tilt: z.boolean(),
  blend: z.enum(BLEND_MODES as [string, ...string[]]),
});
export type Brush = z.infer<typeof BrushSchema>;

const plain: Brush = {
  name: "Soft round",
  size: 60,
  hardness: 0,
  opacity: 1,
  flow: 1,
  spacing: 0.12,
  angle: 0,
  roundness: 1,
  texture: "none",
  textureDepth: 0.6,
  scatter: 0,
  count: 1,
  sizeJitter: 0,
  angleJitter: 0,
  flowJitter: 0,
  smoothing: 0.2,
  pressureSize: true,
  pressureOpacity: false,
  tilt: false,
  blend: "normal",
};
export const BRUSHES: readonly Brush[] = [
  plain,
  { ...plain, name: "Hard round", hardness: 1, spacing: 0.08 },
  { ...plain, name: "Airbrush", flow: 0.08, pressureSize: false, pressureOpacity: true },
  {
    ...plain,
    name: "Pencil",
    size: 5,
    hardness: 0.9,
    texture: "grain",
    textureDepth: 0.5,
    tilt: true,
    pressureOpacity: true,
  },
  { ...plain, name: "Ink", size: 12, hardness: 1, spacing: 0.04, smoothing: 0.6 },
  {
    ...plain,
    name: "Chalk",
    size: 48,
    hardness: 0.8,
    texture: "chalk",
    textureDepth: 0.95,
    roundness: 0.5,
    angle: 30,
    spacing: 0.08,
  },
  {
    ...plain,
    name: "Calligraphy",
    size: 24,
    hardness: 1,
    roundness: 0.15,
    angle: 45,
    spacing: 0.02,
  },
  {
    ...plain,
    name: "Spray",
    size: 14,
    hardness: 0.6,
    scatter: 3,
    count: 4,
    spacing: 0.4,
    sizeJitter: 0.7,
    flowJitter: 0.5,
  },
  // Pens and pencils
  {
    ...plain,
    name: "Fine liner",
    size: 4,
    hardness: 1,
    spacing: 0.05,
    smoothing: 0.5,
    pressureSize: false,
  },
  {
    ...plain,
    name: "Soft pencil",
    size: 14,
    hardness: 0.5,
    texture: "grain",
    textureDepth: 1,
    flow: 0.16,
    tilt: true,
    pressureOpacity: true,
    spacing: 0.06,
  },
  {
    ...plain,
    name: "Coloured pencil",
    size: 10,
    hardness: 0.75,
    texture: "chalk",
    textureDepth: 0.88,
    flow: 0.4,
    tilt: true,
    pressureOpacity: true,
    spacing: 0.08,
  },
  {
    ...plain,
    name: "Marker",
    size: 34,
    hardness: 0.95,
    roundness: 0.4,
    angle: 60,
    opacity: 0.65,
    spacing: 0.04,
    pressureSize: false,
    blend: "multiply",
  },
  {
    ...plain,
    name: "Highlighter",
    size: 46,
    hardness: 1,
    roundness: 0.3,
    angle: 80,
    opacity: 0.4,
    spacing: 0.03,
    pressureSize: false,
    smoothing: 0.5,
    blend: "multiply",
  },
  {
    ...plain,
    name: "Dry nib",
    size: 18,
    hardness: 1,
    roundness: 0.2,
    angle: 35,
    texture: "chalk",
    textureDepth: 0.95,
    spacing: 0.03,
    smoothing: 0.45,
    flow: 0.5,
  },
  // Dry media
  {
    ...plain,
    name: "Charcoal",
    size: 56,
    hardness: 0.65,
    texture: "chalk",
    textureDepth: 1,
    flow: 0.6,
    roundness: 0.35,
    angle: 20,
    angleJitter: 0.06,
    spacing: 0.06,
    tilt: true,
    pressureOpacity: true,
  },
  {
    ...plain,
    name: "Pastel",
    size: 70,
    hardness: 0.7,
    texture: "paper",
    textureDepth: 1,
    flow: 0.45,
    roundness: 0.7,
    spacing: 0.08,
    sizeJitter: 0.12,
  },
  {
    ...plain,
    name: "Wax crayon",
    size: 26,
    hardness: 0.9,
    texture: "chalk",
    textureDepth: 0.96,
    flow: 0.7,
    spacing: 0.1,
    sizeJitter: 0.2,
    angleJitter: 1,
    roundness: 0.75,
  },
  // Wet media
  {
    ...plain,
    name: "Watercolour wash",
    size: 130,
    hardness: 0.75,
    opacity: 0.35,
    flow: 0.4,
    texture: "paper",
    textureDepth: 0.35,
    sizeJitter: 0.15,
    spacing: 0.1,
    blend: "multiply",
  },
  {
    ...plain,
    name: "Watercolour drops",
    size: 60,
    hardness: 0.85,
    opacity: 0.55,
    flow: 0.35,
    scatter: 1.1,
    count: 2,
    spacing: 0.6,
    sizeJitter: 0.8,
    flowJitter: 0.6,
    blend: "multiply",
  },
  {
    ...plain,
    name: "Worn paint",
    size: 54,
    hardness: 0.9,
    texture: "chalk",
    textureDepth: 0.88,
    roundness: 0.6,
    angle: 25,
    spacing: 0.04,
    smoothing: 0.35,
    flow: 0.22,
  },
  {
    ...plain,
    name: "Fine grain",
    size: 74,
    hardness: 0.85,
    texture: "grain",
    textureDepth: 1,
    flow: 0.09,
    roundness: 0.4,
    angle: 15,
    spacing: 0.07,
    pressureOpacity: true,
  },
  {
    ...plain,
    name: "Gouache",
    size: 44,
    hardness: 0.95,
    texture: "paper",
    textureDepth: 0.95,
    roundness: 0.55,
    angle: 10,
    sizeJitter: 0.06,
    spacing: 0.05,
    flow: 0.16,
  },
  // Marks left by things
  {
    ...plain,
    name: "Splatter",
    size: 15,
    hardness: 0.95,
    scatter: 4,
    count: 5,
    spacing: 1.1,
    sizeJitter: 1,
    pressureSize: false,
  },
  {
    ...plain,
    name: "Dust",
    size: 6,
    hardness: 0.5,
    scatter: 4,
    count: 6,
    spacing: 1.6,
    sizeJitter: 0.8,
    flowJitter: 0.8,
    pressureSize: false,
  },
  {
    ...plain,
    name: "Snow",
    size: 18,
    hardness: 0.35,
    scatter: 4,
    count: 3,
    spacing: 1.5,
    sizeJitter: 0.85,
    flowJitter: 0.4,
    pressureSize: false,
  },
  {
    ...plain,
    name: "Grass",
    size: 60,
    hardness: 0.95,
    roundness: 0.06,
    angle: 90,
    angleJitter: 0.14,
    scatter: 0.25,
    count: 3,
    spacing: 0.1,
    sizeJitter: 0.6,
    flowJitter: 0.35,
  },
  {
    ...plain,
    name: "Hatching",
    size: 40,
    hardness: 0.95,
    roundness: 0.05,
    angle: -45,
    spacing: 0.2,
    pressureSize: false,
    smoothing: 0.5,
  },
  {
    ...plain,
    name: "Fur",
    size: 26,
    hardness: 0.7,
    roundness: 0.08,
    angle: 65,
    angleJitter: 0.1,
    scatter: 0.6,
    count: 5,
    spacing: 0.12,
    flow: 0.6,
    sizeJitter: 0.5,
    flowJitter: 0.6,
  },
  // Light and tone
  {
    ...plain,
    name: "Smoke",
    size: 180,
    flow: 0.13,
    scatter: 0.35,
    count: 2,
    spacing: 0.15,
    sizeJitter: 0.6,
    flowJitter: 0.8,
    texture: "paper",
    textureDepth: 0.4,
    pressureOpacity: true,
  },
  {
    ...plain,
    name: "Glow",
    size: 140,
    flow: 0.12,
    pressureSize: false,
    pressureOpacity: true,
    blend: "screen",
  },
];

// ── the dab ──────────────────────────────────────────────────────────────────
const STEPS = 1024;
const profiles = new Map<string, Float32Array>();
/** Coverage by the square of the distance from the middle, so no root is needed per pixel. */
export function profile(hardness: number, size: number): Float32Array {
  // In steps, so that a table made for one dab is right for every other that finds it.
  const radius = size < 20 ? Math.round(size * 20) / 20 : Math.round(size);
  const key = `${hardness.toFixed(3)}:${radius}`;
  let table = profiles.get(key);
  if (table) return table;
  // At least one pixel of softness, so hard brushes have no stairs.
  const wide = Math.max(1 - hardness, 1 / Math.max(radius, 0.5));
  const reach = 1 + 0.5 / Math.max(radius, 0.5);
  table = new Float32Array(STEPS + 2);
  for (let i = 0; i <= STEPS; i++) {
    const t = Math.sqrt(i / STEPS) * reach;
    const c = Math.max(0, Math.min(1, (reach - t) / wide));
    table[i] = c * c * (3 - 2 * c);
  }
  if (profiles.size > 64) profiles.clear();
  profiles.set(key, table);
  return table;
}
export const PROFILE_STEPS = STEPS;

const SIDE = 256;
const textures = new Map<Texture, Float32Array>();
/** A repeating square of heights, 0 to 1. */
export function textureOf(kind: Texture): Float32Array | null {
  if (kind === "none") return null;
  let out = textures.get(kind);
  if (out) return out;
  const noise = (x: number, y: number, cell: number, seed: number) => {
    const n = SIDE / cell;
    const gx = x / cell;
    const gy = y / cell;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const s = (t: number) => t * t * (3 - 2 * t);
    const fx = s(gx - ix);
    const fy = s(gy - iy);
    const h = (i: number, j: number) => speckle((i % n) + seed * 977, j % n);
    return (
      (h(ix, iy) * (1 - fx) + h(ix + 1, iy) * fx) * (1 - fy) +
      (h(ix, iy + 1) * (1 - fx) + h(ix + 1, iy + 1) * fx) * fy
    );
  };
  out = new Float32Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const fine = noise(x, y, 1, 1);
      const mid = noise(x, y, 4, 2);
      const large = noise(x, y, 16, 3);
      let v = fine;
      if (kind === "paper") v = 0.35 + fine * 0.2 + mid * 0.35 + large * 0.25;
      if (kind === "chalk") v = (mid * 0.55 + fine * 0.45 + large * 0.3 - 0.45) * 4;
      if (kind === "canvas") {
        const weave = Math.abs(Math.sin((x * Math.PI) / 4)) * Math.abs(Math.sin((y * Math.PI) / 4));
        v = 0.25 + weave * 0.7 + fine * 0.15;
      }
      if (kind === "grain") v = 0.2 + fine * 1.1;
      out[y * SIDE + x] = Math.max(0, Math.min(1, v));
    }
  }
  textures.set(kind, out);
  return out;
}
export const TEXTURE_SIDE = SIDE;

// ── the way of the hand ──────────────────────────────────────────────────────
export interface Sample {
  x: number;
  y: number;
  /** 0 to 1; 1 for a mouse. */
  pressure: number;
  /** Degrees from upright, to the right and towards the person. */
  tiltX: number;
  tiltY: number;
}
export interface Dab {
  x: number;
  y: number;
  radius: number;
  angle: number;
  roundness: number;
  flow: number;
}

/** Same seed, same stroke: undone and redone work looks alike, and tests can rely on it. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turns pointer samples into dabs at even distances along a smooth curve. */
export class Path {
  private readonly brush: Brush;
  private readonly next: () => number;
  private hand: Sample | null = null;
  private last: Sample | null = null;
  private middle: Sample | null = null;
  /** Distance still to go until the next dab. */
  private left = 0;

  constructor(brush: Brush, seed = 1) {
    this.brush = brush;
    this.next = random(seed);
  }

  private dabs(at: Sample, out: Dab[]): void {
    const b = this.brush;
    const size = b.size * (b.pressureSize ? Math.max(0.02, at.pressure) : 1);
    let { angle, roundness } = b;
    if (b.tilt && (at.tiltX || at.tiltY)) {
      const lean = Math.min(1, Math.hypot(at.tiltX, at.tiltY) / 70);
      angle = (Math.atan2(at.tiltY, at.tiltX) * 180) / Math.PI;
      roundness = Math.max(0.15, roundness * (1 - lean * 0.75));
    }
    for (let i = 0; i < b.count; i++) {
      const far = b.scatter * size;
      out.push({
        x: at.x + (far ? (this.next() - 0.5) * 2 * far : 0),
        y: at.y + (far ? (this.next() - 0.5) * 2 * far : 0),
        radius: Math.max(0.35, (size / 2) * (b.sizeJitter ? 1 - b.sizeJitter * this.next() : 1)),
        angle: angle + (b.angleJitter ? (this.next() - 0.5) * 360 * b.angleJitter : 0),
        roundness,
        flow:
          b.flow *
          (b.pressureOpacity ? at.pressure : 1) *
          (b.flowJitter ? 1 - b.flowJitter * this.next() : 1),
      });
    }
  }

  private line(a: Sample, b: Sample, out: Dab[]): void {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let at = this.left;
    while (at <= length) {
      const t = length ? at / length : 0;
      const here = {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        pressure: a.pressure + (b.pressure - a.pressure) * t,
        tiltX: a.tiltX + (b.tiltX - a.tiltX) * t,
        tiltY: a.tiltY + (b.tiltY - a.tiltY) * t,
      };
      this.dabs(here, out);
      const size = this.brush.size * (this.brush.pressureSize ? Math.max(0.02, here.pressure) : 1);
      at += Math.max(0.5, size * this.brush.spacing * (size < 12 ? 0.8 : 1));
    }
    this.left = at - length;
  }

  private curve(a: Sample, control: Sample, b: Sample, out: Dab[]): void {
    const rough =
      Math.hypot(control.x - a.x, control.y - a.y) + Math.hypot(b.x - control.x, b.y - control.y);
    const steps = Math.max(1, Math.min(32, Math.ceil(rough / 6)));
    let from = a;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mix = (key: keyof Sample) =>
        (1 - t) ** 2 * a[key] + 2 * t * (1 - t) * control[key] + t * t * b[key];
      const to = {
        x: mix("x"),
        y: mix("y"),
        pressure: mix("pressure"),
        tiltX: mix("tiltX"),
        tiltY: mix("tiltY"),
      };
      this.line(from, to, out);
      from = to;
    }
  }

  add(sample: Sample): Dab[] {
    const out: Dab[] = [];
    if (!this.hand || !this.last) {
      this.hand = this.last = this.middle = sample;
      this.line(sample, sample, out);
      return out;
    }
    const k = 1 - this.brush.smoothing * 0.85;
    const mix = (key: keyof Sample) =>
      (this.hand as Sample)[key] + (sample[key] - (this.hand as Sample)[key]) * k;
    this.hand = {
      x: mix("x"),
      y: mix("y"),
      pressure: mix("pressure"),
      tiltX: sample.tiltX,
      tiltY: sample.tiltY,
    };
    this.reach(this.hand, out);
    this.end = sample;
    return out;
  }
  private end: Sample | null = null;

  private reach(to: Sample, out: Dab[]): void {
    const last = this.last as Sample;
    const middle = {
      ...to,
      x: (last.x + to.x) / 2,
      y: (last.y + to.y) / 2,
      pressure: (last.pressure + to.pressure) / 2,
    };
    this.curve(this.middle as Sample, last, middle, out);
    this.middle = middle;
    this.last = to;
  }

  /** Catches up with where the hand let go. */
  finish(): Dab[] {
    const out: Dab[] = [];
    if (!this.end || !this.last) return out;
    this.reach(this.end, out);
    this.line(this.middle as Sample, this.end, out);
    return out;
  }
}
