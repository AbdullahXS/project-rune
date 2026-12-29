/** Colour adjustments. Each is a plain description, so it can be edited again at any time. */
import type { CurvePoints } from "@rune/document";
import { CURVE_SIZE, curveTable } from "@rune/render/curves";
import { z } from "zod";

const unit = z.number().min(0).max(1);
const signed = z.number().min(-1).max(1);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const trio = z.tuple([signed, signed, signed]);
const quad = z.tuple([signed, signed, signed, signed]);
const mixRow = z.tuple([
  z.number().min(-2).max(2),
  z.number().min(-2).max(2),
  z.number().min(-2).max(2),
  z.number().min(-2).max(2),
]);
const level = z.strictObject({
  inBlack: unit,
  inWhite: unit,
  gamma: z.number().min(0.1).max(9.99),
  outBlack: unit,
  outWhite: unit,
});
const curve = z
  .array(z.tuple([unit, unit]))
  .min(2)
  .max(32);
const hsl = z.strictObject({ h: z.number().min(-180).max(180), s: signed, l: signed });

export const HUE_RANGES = ["reds", "yellows", "greens", "cyans", "blues", "magentas"] as const;
export const COLOUR_RANGES = [...HUE_RANGES, "whites", "neutrals", "blacks"] as const;

export const AdjustSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("levels"), rgb: level, red: level, green: level, blue: level }),
  z.strictObject({ type: z.literal("curves"), rgb: curve, red: curve, green: curve, blue: curve }),
  z.strictObject({ type: z.literal("brightness"), brightness: signed, contrast: signed }),
  z.strictObject({
    type: z.literal("exposure"),
    /** Stops. */
    exposure: z.number().min(-10).max(10),
    offset: z.number().min(-0.5).max(0.5),
    gamma: z.number().min(0.1).max(9.99),
  }),
  z.strictObject({ type: z.literal("balance"), temperature: signed, tint: signed }),
  z.strictObject({
    type: z.literal("hue"),
    master: hsl,
    reds: hsl,
    yellows: hsl,
    greens: hsl,
    cyans: hsl,
    blues: hsl,
    magentas: hsl,
    /** One hue for everything: `master.h` as the hue itself, `master.s` from 0 up as its strength. */
    colorize: z.boolean(),
  }),
  z.strictObject({ type: z.literal("vibrance"), vibrance: signed, saturation: signed }),
  z.strictObject({
    type: z.literal("colour-balance"),
    shadows: trio,
    midtones: trio,
    highlights: trio,
    keepLight: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("mono"),
    reds: z.number().min(-2).max(3),
    yellows: z.number().min(-2).max(3),
    greens: z.number().min(-2).max(3),
    cyans: z.number().min(-2).max(3),
    blues: z.number().min(-2).max(3),
    magentas: z.number().min(-2).max(3),
    tint: hex.nullable(),
    tintAmount: unit,
  }),
  z.strictObject({
    type: z.literal("gradient-map"),
    stops: z
      .array(z.strictObject({ at: unit, color: hex }))
      .min(2)
      .max(16),
    reverse: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("mixer"),
    /** For each output channel: share of red, green and blue, and a constant. */
    red: mixRow,
    green: mixRow,
    blue: mixRow,
    /** Red's row makes a grey picture. */
    mono: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("selective"),
    /** Cyan, magenta, yellow and black for each range of colours. */
    reds: quad,
    yellows: quad,
    greens: quad,
    cyans: quad,
    blues: quad,
    magentas: quad,
    whites: quad,
    neutrals: quad,
    blacks: quad,
    absolute: z.boolean(),
  }),
  z.strictObject({ type: z.literal("posterise"), levels: z.number().int().min(2).max(255) }),
  z.strictObject({ type: z.literal("threshold"), level: unit }),
  z.strictObject({ type: z.literal("invert") }),
  z.strictObject({
    type: z.literal("lut"),
    name: z.string().max(120),
    size: z.number().int().min(2).max(65),
    min: z.tuple([z.number(), z.number(), z.number()]),
    max: z.tuple([z.number(), z.number(), z.number()]),
    /** Red fastest, 16 bits a channel from 0 to 1, base64. */
    table: z.string().max(2_300_000),
    amount: unit,
  }),
]);
export type Adjust = z.infer<typeof AdjustSchema>;
export type AdjustType = Adjust["type"];
export type AdjustOf<T extends AdjustType> = Extract<Adjust, { type: T }>;

export const ADJUST_NAMES: Record<AdjustType, string> = {
  levels: "Levels",
  curves: "Curves",
  brightness: "Brightness and contrast",
  exposure: "Exposure",
  balance: "White balance",
  hue: "Hue and saturation",
  vibrance: "Vibrance",
  "colour-balance": "Colour balance",
  mono: "Black and white",
  "gradient-map": "Gradient map",
  mixer: "Channel mixer",
  selective: "Selective colour",
  posterise: "Posterise",
  threshold: "Threshold",
  invert: "Invert",
  lut: "Lookup table",
};

const flat = { inBlack: 0, inWhite: 1, gamma: 1, outBlack: 0, outWhite: 1 };
const still = { h: 0, s: 0, l: 0 };
const line: [number, number][] = [
  [0, 0],
  [1, 1],
];
const none: [number, number, number, number] = [0, 0, 0, 0];

/** Every setting at the value that changes nothing, or for effects at a usual one. */
export function neutral(type: Exclude<AdjustType, "lut">): Adjust {
  switch (type) {
    case "levels":
      return { type, rgb: { ...flat }, red: { ...flat }, green: { ...flat }, blue: { ...flat } };
    case "curves":
      return { type, rgb: line, red: line, green: line, blue: line };
    case "brightness":
      return { type, brightness: 0, contrast: 0 };
    case "exposure":
      return { type, exposure: 0, offset: 0, gamma: 1 };
    case "balance":
      return { type, temperature: 0, tint: 0 };
    case "hue":
      return {
        type,
        master: still,
        reds: still,
        yellows: still,
        greens: still,
        cyans: still,
        blues: still,
        magentas: still,
        colorize: false,
      };
    case "vibrance":
      return { type, vibrance: 0, saturation: 0 };
    case "colour-balance":
      return {
        type,
        shadows: [0, 0, 0],
        midtones: [0, 0, 0],
        highlights: [0, 0, 0],
        keepLight: true,
      };
    case "mono":
      return {
        type,
        reds: 0.4,
        yellows: 0.6,
        greens: 0.4,
        cyans: 0.6,
        blues: 0.2,
        magentas: 0.8,
        tint: null,
        tintAmount: 0.5,
      };
    case "gradient-map":
      return {
        type,
        stops: [
          { at: 0, color: "#000000" },
          { at: 1, color: "#ffffff" },
        ],
        reverse: false,
      };
    case "mixer":
      return { type, red: [1, 0, 0, 0], green: [0, 1, 0, 0], blue: [0, 0, 1, 0], mono: false };
    case "selective":
      return {
        type,
        reds: none,
        yellows: none,
        greens: none,
        cyans: none,
        blues: none,
        magentas: none,
        whites: none,
        neutrals: none,
        blacks: none,
        absolute: false,
      };
    case "posterise":
      return { type, levels: 4 };
    case "threshold":
      return { type, level: 0.5 };
    case "invert":
      return { type };
  }
}

// ── arithmetic ───────────────────────────────────────────────────────────────
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const toLinear = (v: number) =>
  v <= 0.04045 ? Math.max(v, 0) / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
export const toDisplay = (v: number) =>
  v <= 0.0031308 ? Math.max(v, 0) * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** From 0 to 255 a channel; what follows the third is left out. */
export const toHex = (values: ArrayLike<number>): string =>
  `#${[0, 1, 2]
    .map((i) =>
      Math.round(values[i] as number)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
export const hexToRgb = (color: string): [number, number, number] => {
  const v = Number.parseInt(color.slice(1), 16);
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

/** Changes the colours of `px` (RGBA, 0 to 1) in place. Opacity is left alone. */
export type Adjuster = (px: Float32Array) => void;

const FINE = 4096;
/** A function of one channel worked out for 4096 values. */
function table(f: (v: number) => number): Float32Array {
  const out = new Float32Array(FINE + 2);
  for (let i = 0; i <= FINE; i++) out[i] = f(i / FINE);
  out[FINE + 1] = out[FINE] as number;
  return out;
}
/** One function per channel, or for all three, with straight lines between the table's values. */
function perChannel(
  fr: (v: number) => number,
  fg?: (v: number) => number,
  fb?: (v: number) => number,
): Adjuster {
  const r = table(fr);
  const tables = [r, fg ? table(fg) : r, fb ? table(fb) : r];
  return (px) => {
    for (let c = 0; c < 3; c++) {
      const t = tables[c] as Float32Array;
      for (let i = c; i < px.length; i += 4) {
        const v = px[i] as number;
        const at = (v < 0 ? 0 : v > 1 ? 1 : v) * FINE;
        const k = at | 0;
        const a = t[k] as number;
        px[i] = a + ((t[k + 1] as number) - a) * (at - k);
      }
    }
  };
}
/** The same without a table, for functions with steps in them. */
const stepped =
  (f: (v: number) => number): Adjuster =>
  (px) => {
    for (let i = 0; i < px.length; i++) if ((i & 3) !== 3) px[i] = f(px[i] as number);
  };

const levelFunction = (l: z.infer<typeof level>) => (v: number) => {
  const t = clamp((v - l.inBlack) / Math.max(l.inWhite - l.inBlack, 1e-4));
  return l.outBlack + (l.outWhite - l.outBlack) * (l.gamma === 1 ? t : t ** (1 / l.gamma));
};

/** Table of a tone curve or gradient, read the way the graphics chip reads it. */
function fromTable(table: Float32Array, channel: number) {
  return (v: number) => {
    const at = clamp(v) * (CURVE_SIZE - 1);
    const i = at | 0;
    const j = Math.min(i + 1, CURVE_SIZE - 1);
    const a = table[i * 4 + channel] as number;
    return a + ((table[j * 4 + channel] as number) - a) * (at - i);
  };
}

/** Points in order and with no two at the same place, which the curve needs. */
const tidy = (points: readonly (readonly [number, number])[]): CurvePoints => {
  const out: [number, number][] = [];
  for (const [x, y] of [...points].sort((a, b) => a[0] - b[0])) {
    if (out.length && x - (out.at(-1) as [number, number])[0] < 1e-3) continue;
    out.push([x, y]);
  }
  if (out.length < 2) out.push([(out[0]?.[0] ?? 0) + 1e-3, out[0]?.[1] ?? 0]);
  return out as CurvePoints;
};
export const curvesTable = (a: AdjustOf<"curves">) =>
  curveTable(tidy(a.rgb), tidy(a.red), tidy(a.green), tidy(a.blue));

export function gradientTable(a: AdjustOf<"gradient-map">): Float32Array {
  const stops = [...a.stops]
    .sort((x, y) => x.at - y.at)
    .map((s) => ({ at: s.at, rgb: hexToRgb(s.color) }));
  const out = new Float32Array(CURVE_SIZE * 4);
  for (let i = 0; i < CURVE_SIZE; i++) {
    const t = a.reverse ? 1 - i / (CURVE_SIZE - 1) : i / (CURVE_SIZE - 1);
    let k = stops.findIndex((s) => s.at >= t);
    if (k < 0) k = stops.length - 1;
    const hi = stops[k] as (typeof stops)[0];
    const lo = stops[Math.max(0, k - 1)] as (typeof stops)[0];
    const f = hi.at > lo.at ? clamp((t - lo.at) / (hi.at - lo.at)) : 1;
    for (let c = 0; c < 3; c++) {
      const [from, to] = [lo.rgb[c] as number, hi.rgb[c] as number];
      out[i * 4 + c] = from + (to - from) * f;
    }
    out[i * 4 + 3] = 1;
  }
  return out;
}

const rgb = new Float64Array(3);
const hueOf = (r: number, g: number, b: number, max: number, d: number) =>
  d <= 0
    ? 0
    : max === r
      ? (((g - b) / d) * 60 + 360) % 360
      : max === g
        ? ((b - r) / d) * 60 + 120
        : ((r - g) / d) * 60 + 240;
/** Leaves the colour in `rgb`. Hue in degrees. */
function fromHsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  rgb[0] = f(0);
  rgb[1] = f(8);
  rgb[2] = f(4);
}

function hueAdjuster(a: AdjustOf<"hue">): Adjuster {
  const ranges = HUE_RANGES.map((name) => a[name]);
  const any = ranges.some((r) => r.h || r.s || r.l);
  const { master } = a;
  return (px) => {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] as number;
      const g = px[i + 1] as number;
      const b = px[i + 2] as number;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      let l = (max + min) / 2;
      let s = d <= 0 ? 0 : d / Math.max(1 - Math.abs(2 * l - 1), 1e-6);
      let h = hueOf(r, g, b, max, d);
      let dl = master.l;
      if (a.colorize) {
        h = (master.h + 360) % 360;
        s = clamp(master.s < 0 ? 0 : master.s);
      } else {
        let dh = master.h;
        let ds = master.s;
        if (any && d > 0) {
          // Each range is whole within 15° of its colour and gone at 45°, so two always add up to 1.
          const at = Math.floor(h / 60);
          for (let k = at; k <= at + 1; k++) {
            const w = clamp((45 - Math.abs(h - k * 60)) / 30);
            const range = ranges[k % 6] as (typeof ranges)[0];
            dh += range.h * w;
            ds += range.s * w;
            // Grey has no hue, so a range must not change its brightness.
            dl += range.l * w * Math.min(1, s * 4);
          }
        }
        h = (h + dh + 720) % 360;
        s = clamp(s * (1 + Math.max(-1, ds)));
      }
      l = dl >= 0 ? l + (1 - l) * Math.min(1, dl) : l * (1 + Math.max(-1, dl));
      fromHsl(h, s, l);
      px[i] = rgb[0] as number;
      px[i + 1] = rgb[1] as number;
      px[i + 2] = rgb[2] as number;
    }
  };
}

function balanceAdjuster(a: AdjustOf<"colour-balance">): Adjuster {
  return (px) => {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] as number;
      const g = px[i + 1] as number;
      const b = px[i + 2] as number;
      const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
      const low = clamp((0.333 - l) / 0.25 + 0.5) * 0.7;
      const high = clamp((l - 0.667) / 0.25 + 0.5) * 0.7;
      const mid = clamp((l - 0.333) / 0.25 + 0.5) * clamp((0.667 - l) / 0.25 + 0.5) * 0.7;
      for (let c = 0; c < 3; c++) {
        rgb[c] = clamp(
          (px[i + c] as number) +
            ((a.shadows[c] as number) * low +
              (a.midtones[c] as number) * mid +
              (a.highlights[c] as number) * high),
        );
      }
      if (a.keepLight) {
        const max = Math.max(rgb[0] as number, rgb[1] as number, rgb[2] as number);
        const min = Math.min(rgb[0] as number, rgb[1] as number, rgb[2] as number);
        const d = max - min;
        const m = (max + min) / 2;
        const h = hueOf(rgb[0] as number, rgb[1] as number, rgb[2] as number, max, d);
        fromHsl(h, d <= 0 ? 0 : Math.min(1, d / Math.max(1 - Math.abs(2 * m - 1), 1e-6)), l);
      }
      px[i] = rgb[0] as number;
      px[i + 1] = rgb[1] as number;
      px[i + 2] = rgb[2] as number;
    }
  };
}

function monoAdjuster(a: AdjustOf<"mono">): Adjuster {
  const weights = HUE_RANGES.map((name) => a[name]);
  const tint = a.tint ? hexToRgb(a.tint) : null;
  return (px) => {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] as number;
      const g = px[i + 1] as number;
      const b = px[i + 2] as number;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const mid = r + g + b - max - min;
      // The strongest channel is the primary, the strongest two together the secondary colour.
      const primary = max === r ? 0 : max === g ? 2 : 4;
      const secondary = min === b ? 1 : min === r ? 3 : 5;
      const v = clamp(
        min +
          (max - mid) * (weights[primary] as number) +
          (mid - min) * (weights[secondary] as number),
      );
      for (let c = 0; c < 3; c++) {
        const t = tint?.[c] as number;
        // Soft light with the tint: black and white stay as they are.
        px[i + c] = tint ? v + (2 * t - 1) * (v - v * v) * 2 * a.tintAmount : v;
      }
    }
  };
}

function selectiveAdjuster(a: AdjustOf<"selective">): Adjuster {
  const sets = COLOUR_RANGES.map((name) => a[name]);
  const active = sets.map((s) => s.some(Boolean));
  const w = new Float64Array(9);
  return (px) => {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] as number;
      const g = px[i + 1] as number;
      const b = px[i + 2] as number;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const mid = r + g + b - max - min;
      w.fill(0);
      w[max === r ? 0 : max === g ? 2 : 4] = max - mid;
      w[min === b ? 1 : min === r ? 3 : 5] = mid - min;
      w[6] = Math.max(0, min * 2 - 1);
      w[7] = Math.max(0, 1 - Math.abs(max - 0.5) - Math.abs(min - 0.5));
      w[8] = Math.max(0, 1 - max * 2);
      for (let c = 0; c < 3; c++) {
        const v = px[i + c] as number;
        let sum = v;
        for (let k = 0; k < 9; k++) {
          const share = w[k] as number;
          if (!active[k] || share <= 0) continue;
          const set = sets[k] as (typeof sets)[0];
          const ink = set[c] as number;
          const black = set[3] as number;
          const delta = -(ink + black + ink * black) * (a.absolute ? 1 : 1 - v);
          sum += Math.max(-v, Math.min(1 - v, delta)) * share;
        }
        rgb[c] = clamp(sum);
      }
      px[i] = rgb[0] as number;
      px[i + 1] = rgb[1] as number;
      px[i + 2] = rgb[2] as number;
    }
  };
}

function lutAdjuster(a: AdjustOf<"lut">): Adjuster {
  const table = lutTable(a);
  const { size: n } = a;
  const top = n - 1;
  return (px) => {
    for (let i = 0; i < px.length; i += 4) {
      const at = (c: 0 | 1 | 2) =>
        clamp(((px[i + c] as number) - a.min[c]) / Math.max(a.max[c] - a.min[c], 1e-6)) * top;
      const x = at(0);
      const y = at(1);
      const z = at(2);
      const x0 = Math.min(x | 0, top - 1);
      const y0 = Math.min(y | 0, top - 1);
      const z0 = Math.min(z | 0, top - 1);
      const fx = x - x0;
      const fy = y - y0;
      const fz = z - z0;
      const o = (z0 * n * n + y0 * n + x0) * 3;
      for (let c = 0; c < 3; c++) {
        const v = (dx: number, dy: number, dz: number) =>
          table[o + (dz * n * n + dy * n + dx) * 3 + c] as number;
        const p0 = v(0, 0, 0) + (v(1, 0, 0) - v(0, 0, 0)) * fx;
        const p1 = v(0, 1, 0) + (v(1, 1, 0) - v(0, 1, 0)) * fx;
        const p2 = v(0, 0, 1) + (v(1, 0, 1) - v(0, 0, 1)) * fx;
        const p3 = v(0, 1, 1) + (v(1, 1, 1) - v(0, 1, 1)) * fx;
        const q0 = p0 + (p1 - p0) * fy;
        const q1 = p2 + (p3 - p2) * fy;
        const was = px[i + c] as number;
        px[i + c] = was + (q0 + (q1 - q0) * fz - was) * a.amount;
      }
    }
  };
}

export const balanceGain = (temperature: number, tint: number): [number, number, number] => {
  const gain: [number, number, number] = [
    1 + temperature * 0.35 + tint * 0.12,
    1 - tint * 0.25,
    1 - temperature * 0.35 + tint * 0.12,
  ];
  const l = Math.max(luma(...gain), 1e-3);
  return [gain[0] / l, gain[1] / l, gain[2] / l];
};
export const contrastSlope = (c: number) => (c >= 0 ? 1 + c * c * 3 + c : 1 + c);

function make(a: Adjust): Adjuster {
  switch (a.type) {
    case "levels": {
      const all = levelFunction(a.rgb);
      const [r, g, b] = [a.red, a.green, a.blue].map((l) => {
        const own = levelFunction(l);
        return (v: number) => all(own(v));
      });
      return perChannel(r as (v: number) => number, g, b);
    }
    case "curves": {
      const table = curvesTable(a);
      return perChannel(fromTable(table, 0), fromTable(table, 1), fromTable(table, 2));
    }
    case "brightness": {
      const slope = contrastSlope(a.contrast);
      return perChannel((v) => {
        const lit =
          a.brightness >= 0 ? v + (1 - v) * v * a.brightness * 2 : v * (1 + a.brightness * (1 - v));
        return clamp((clamp(lit) - 0.5) * slope + 0.5);
      });
    }
    case "exposure": {
      const gain = 2 ** a.exposure;
      return perChannel((v) =>
        clamp(toDisplay(Math.max(0, toLinear(v) * gain + a.offset) ** (1 / a.gamma))),
      );
    }
    case "balance": {
      const gain = balanceGain(a.temperature, a.tint);
      const [r, g, b] = gain.map((k) => (v: number) => clamp(toDisplay(toLinear(v) * k)));
      return perChannel(r as (v: number) => number, g, b);
    }
    case "hue":
      return hueAdjuster(a);
    case "vibrance":
      return (px) => {
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i] as number;
          const g = px[i + 1] as number;
          const b = px[i + 2] as number;
          const s = Math.max(r, g, b) - Math.min(r, g, b);
          const l = luma(r, g, b);
          // Dull colours move most; those already strong, and skin, least.
          const skin = r > g && g > b ? 1 - 0.5 * clamp((r - b) * 2) : 1;
          const k = (1 + a.saturation) * (1 + a.vibrance * (1 - s) * (a.vibrance > 0 ? skin : 1));
          px[i] = clamp(l + (r - l) * k);
          px[i + 1] = clamp(l + (g - l) * k);
          px[i + 2] = clamp(l + (b - l) * k);
        }
      };
    case "colour-balance":
      return balanceAdjuster(a);
    case "mono":
      return monoAdjuster(a);
    case "gradient-map": {
      const table = gradientTable(a);
      const [r, g, b] = [0, 1, 2].map((c) => fromTable(table, c)) as [
        (v: number) => number,
        (v: number) => number,
        (v: number) => number,
      ];
      return (px) => {
        for (let i = 0; i < px.length; i += 4) {
          const l = luma(px[i] as number, px[i + 1] as number, px[i + 2] as number);
          px[i] = r(l);
          px[i + 1] = g(l);
          px[i + 2] = b(l);
        }
      };
    }
    case "mixer":
      return (px) => {
        const rows = a.mono ? [a.red, a.red, a.red] : [a.red, a.green, a.blue];
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i] as number;
          const g = px[i + 1] as number;
          const b = px[i + 2] as number;
          for (let c = 0; c < 3; c++) {
            const m = rows[c] as (typeof rows)[0];
            px[i + c] = clamp(r * m[0] + g * m[1] + b * m[2] + m[3]);
          }
        }
      };
    case "selective":
      return selectiveAdjuster(a);
    case "posterise": {
      const n = a.levels;
      return stepped((v) => Math.min(Math.floor(v * n), n - 1) / (n - 1));
    }
    case "threshold":
      return (px) => {
        for (let i = 0; i < px.length; i += 4) {
          const l = luma(px[i] as number, px[i + 1] as number, px[i + 2] as number);
          px[i] = px[i + 1] = px[i + 2] = l >= a.level - 1e-6 ? 1 : 0;
        }
      };
    case "invert":
      return stepped((v) => 1 - v);
    case "lut":
      return lutAdjuster(a);
  }
}

const made = new WeakMap<Adjust, Adjuster>();
/** Tables are worked out once for each description. */
export function adjuster(a: Adjust): Adjuster {
  let f = made.get(a);
  if (!f) {
    f = make(a);
    made.set(a, f);
  }
  return f;
}

// ── lookup tables from .cube files ───────────────────────────────────────────
const tables = new WeakMap<object, Float32Array>();
export function lutTable(a: AdjustOf<"lut">): Float32Array {
  let table = tables.get(a);
  if (table) return table;
  const bytes = Uint8Array.from(atob(a.table), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const count = a.size ** 3 * 3;
  table = new Float32Array(count);
  for (let i = 0; i < count && i * 2 + 1 < bytes.length; i++) {
    table[i] = view.getUint16(i * 2, true) / 65535;
  }
  tables.set(a, table);
  return table;
}

/** Reads a .cube file: three-dimensional tables up to 65 steps, or one-dimensional ones. */
export function parseCube(text: string, name: string): AdjustOf<"lut"> | { error: string } {
  if (text.length > 12_000_000) return { error: "This lookup table is too large." };
  let size = 0;
  let flatSize = 0;
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  let title = name;
  for (const raw of text.split(/\r?\n/)) {
    const row = raw.trim();
    if (!row || row.startsWith("#")) continue;
    const [word = "", ...rest] = row.split(/\s+/);
    if (word === "TITLE") title = row.slice(5).trim().replace(/^"|"$/g, "") || name;
    else if (word === "LUT_3D_SIZE") size = Number(rest[0]);
    else if (word === "LUT_1D_SIZE") flatSize = Number(rest[0]);
    else if (word === "DOMAIN_MIN") for (const c of [0, 1, 2]) min[c] = Number(rest[c]);
    else if (word === "DOMAIN_MAX") for (const c of [0, 1, 2]) max[c] = Number(rest[c]);
    else if (/^[-+.\d]/.test(word)) {
      for (const v of [word, ...rest.slice(0, 2)]) values.push(Number(v));
      if (values.length > 65 ** 3 * 3) return { error: "This lookup table is too large." };
    }
  }
  if ([...min, ...max, ...values].some((v) => !Number.isFinite(v))) {
    return { error: "This lookup table is damaged." };
  }
  if (flatSize >= 2 && flatSize <= 65536 && values.length === flatSize * 3) {
    // The same table for each channel, spread out as a cube.
    const line = values.splice(0);
    size = 33;
    const at = (v: number, c: number) => {
      const x = v * (flatSize - 1);
      const i = Math.min(x | 0, flatSize - 2);
      const a = line[i * 3 + c] as number;
      return a + ((line[i * 3 + 3 + c] as number) - a) * (x - i);
    };
    for (let b = 0; b < size; b++)
      for (let g = 0; g < size; g++)
        for (let r = 0; r < size; r++) values.push(at(r / 32, 0), at(g / 32, 1), at(b / 32, 2));
  }
  if (!Number.isInteger(size) || size < 2 || size > 65 || values.length !== size ** 3 * 3) {
    return { error: "This is not a complete .cube lookup table." };
  }
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  for (const [i, v] of values.entries()) view.setUint16(i * 2, Math.round(clamp(v) * 65535), true);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return {
    type: "lut",
    name: title.slice(0, 120) || "Table",
    size,
    min,
    max,
    table: btoa(binary),
    amount: 1,
  };
}
