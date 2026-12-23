/**
 * The built-in light set-ups: soft boxes with falloff, strip lights and dark gaps, described as
 * data and drawn in code, so no picture has to be licensed. Azimuth 0 is towards the viewer and
 * grows to the right; all light is linear.
 */
import { dot, scale, unit, type V3 } from "./volume.ts";

export type Preset = "soft" | "contrast" | "rim" | "daylight";

export interface Panel {
  /** Azimuth and elevation of the middle, degrees. */
  at: [number, number];
  /** Angular width and height, degrees. */
  size: [number, number];
  light: V3;
  /** Share of the panel over which the edge fades. */
  soft: number;
  /** How much dimmer the corners are than the middle. */
  fall: number;
  round?: boolean;
}

export interface StudioSet {
  top: V3;
  horizon: V3;
  floor: V3;
  panels: Panel[];
  /** What a surface facing the viewer shows of white: sets the exposure. */
  level: number;
}

const grey = (v: number): V3 => [v, v, v];
const box = (
  at: [number, number],
  size: [number, number],
  light: number | V3,
  soft = 0.3,
  fall = 0.35,
): Panel => ({
  at,
  size,
  light: typeof light === "number" ? grey(light) : light,
  soft,
  fall,
});

export const STUDIO_SETS: Record<Preset, StudioSet> = {
  soft: {
    top: grey(0.42),
    horizon: grey(0.22),
    floor: grey(0.14),
    panels: [
      box([-38, 34], [62, 48], 4.2, 0.35, 0.45),
      box([62, 8], [30, 80], 1.6, 0.5, 0.4),
      box([0, 82], [100, 44], 2.6, 0.4, 0.3),
      box([128, 12], [12, 105], 5.5, 0.15, 0.15),
      box([-135, 18], [9, 95], 3.4, 0.15, 0.15),
      // The bounce card on the table, which gives the underside of polished things a shape.
      box([10, -48], [95, 30], 0.9, 0.7, 0.5),
      // Low in front, where flat faces seen from a little above look back to.
      box([14, -6], [88, 34], 0.55, 0.85, 0.5),
    ],
    level: 0.88,
  },
  contrast: {
    top: grey(0.035),
    horizon: grey(0.018),
    floor: grey(0.006),
    panels: [
      box([-58, 26], [44, 64], 7, 0.2, 0.55),
      box([78, 4], [7, 110], 5, 0.1, 0.1),
      box([24, 72], [34, 18], 2.2, 0.4, 0.3),
      box([165, 30], [50, 12], 3, 0.3, 0.2),
      box([8, -10], [80, 30], 0.5, 0.85, 0.6),
    ],
    level: 0.62,
  },
  rim: {
    top: grey(0.02),
    horizon: grey(0.01),
    floor: grey(0.004),
    panels: [
      box([118, 8], [16, 125], 11, 0.25, 0.1),
      box([-118, 8], [16, 125], 11, 0.25, 0.1),
      box([180, 62], [90, 14], 5, 0.3, 0.2),
      box([-18, 40], [46, 30], 0.5, 0.6, 0.4),
      box([10, -8], [90, 22], 0.12, 0.85, 0.6),
    ],
    level: 0.24,
  },
  daylight: {
    top: [0.2, 0.38, 0.82],
    horizon: [0.82, 0.88, 0.98],
    floor: [0.2, 0.165, 0.125],
    panels: [{ ...box([-42, 44], [5, 5], [210, 188, 150], 0.35, 0), round: true }],
    level: 1,
  },
};

export function direction([azimuth, elevation]: [number, number]): V3 {
  const a = (azimuth * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

/** Middle, right and up of a panel, the last two as long as half its size on the unit plane. */
export function panelAxes(panel: Panel): { middle: V3; right: V3; up: V3 } {
  const middle = direction(panel.at);
  const a = (panel.at[0] * Math.PI) / 180;
  const flat: V3 = [Math.cos(a), 0, -Math.sin(a)];
  const up = unit([
    middle[1] * flat[2] - middle[2] * flat[1],
    middle[2] * flat[0] - middle[0] * flat[2],
    middle[0] * flat[1] - middle[1] * flat[0],
  ]);
  const half = (degrees: number) => Math.tan((degrees * Math.PI) / 360);
  return {
    middle,
    right: scale(flat, 1 / half(panel.size[0])),
    up: scale(up, 1 / half(panel.size[1])),
  };
}

const smooth = (low: number, high: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** The light coming from a direction; the shader of environment.ts does the same. */
export function radiance(set: StudioSet, d: V3): V3 {
  const [from, to, k] =
    d[1] >= 0
      ? [set.horizon, set.top, d[1] ** 0.6]
      : [set.horizon, set.floor, Math.min(1, -d[1] * 3)];
  const out = from.map((v, i) => v + (to[i]! - v) * k) as V3;
  for (const panel of set.panels) {
    const { middle, right, up } = panelAxes(panel);
    const t = dot(d, middle);
    if (t <= 0) continue;
    const x = Math.abs(dot(d, right) / t);
    const y = Math.abs(dot(d, up) / t);
    const edge = 1 - panel.soft;
    const cover = panel.round
      ? 1 - smooth(edge, 1, Math.hypot(x, y))
      : (1 - smooth(edge, 1, x)) * (1 - smooth(edge, 1, y));
    const dim = 1 - panel.fall * Math.min(1, (x * x + y * y) / 2);
    for (let i = 0; i < 3; i++) out[i] = out[i]! + panel.light[i]! * cover * dim;
  }
  return out;
}

/** Evenly spread directions (a Fibonacci sphere). */
export const around = (count: number): V3[] =>
  Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963229728653;
    return [r * Math.cos(a), y, r * Math.sin(a)] as V3;
  });

const luma = (c: V3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** What a white matte surface facing `normal` shows under the set, before its gain. */
export function shown(set: StudioSet, normal: V3, count = 6000): number {
  let sum = 0;
  for (const d of around(count)) {
    const cos = dot(d, normal);
    if (cos > 0) sum += luma(radiance(set, d)) * cos;
  }
  return (sum * 4) / count;
}
