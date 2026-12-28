/** What a person can change about a RAW photo. Every number has a value that changes nothing. */

/** The eight ranges of hue, in order around the circle. */
export const HUES = [
  "red",
  "orange",
  "yellow",
  "green",
  "aqua",
  "blue",
  "purple",
  "magenta",
] as const;
export type HueName = (typeof HUES)[number];
export interface HueChange {
  /** −100 to 100 each. */
  hue: number;
  saturation: number;
  light: number;
}

export interface Settings {
  /** Stops, −5 to 5. */
  exposure: number;
  /** The light of the scene. Absent: as the camera measured. */
  kelvin?: number;
  /** −150 (green) to 150 (magenta). */
  tint?: number;
  /** −100 to 100, as are the next. */
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  contrast: number;
  vibrance: number;
  saturation: number;
  /** Points of the tone curve, 0 to 1 both ways, from left to right. Absent: a straight line. */
  curve?: [number, number][];
  hues?: Partial<Record<HueName, HueChange>>;
  /** 0 to 100. */
  sharpen: number;
  /** 0 to 100. Absent: worked out from the noise of the file. */
  noise?: number;
  colourNoise?: number;
  /** Corrections that the file has data for. */
  distortion: boolean;
  shading: boolean;
  /** Works out burnt-out parts from the colours that still have detail. */
  rebuild: boolean;
  /** "camera" follows the brightness of the camera's own JPEG; "flat" leaves the light as it was. */
  look: "camera" | "flat";
}

export const NEUTRAL: Settings = {
  exposure: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  contrast: 0,
  vibrance: 0,
  saturation: 0,
  sharpen: 40,
  distortion: true,
  shading: true,
  rebuild: true,
  look: "camera",
};

/** The groups offered when settings are copied to other pictures. */
export const GROUPS = {
  light: ["exposure", "highlights", "shadows", "whites", "blacks", "contrast", "look", "rebuild"],
  balance: ["kelvin", "tint"],
  curve: ["curve"],
  colour: ["vibrance", "saturation", "hues"],
  detail: ["sharpen", "noise", "colourNoise"],
  lens: ["distortion", "shading"],
} as const satisfies Record<string, readonly (keyof Settings)[]>;
export type Group = keyof typeof GROUPS;

/** `from`'s values for these groups on top of `onto`. What is absent in `from` becomes absent. */
export function copyGroups(from: Settings, onto: Settings, groups: readonly Group[]): Settings {
  const out: Record<string, unknown> = { ...onto };
  for (const group of groups) {
    for (const key of GROUPS[group]) {
      if (from[key] === undefined) delete out[key];
      else out[key] = structuredClone(from[key]);
    }
  }
  return out as unknown as Settings;
}

export const isNeutral = (s: Settings): boolean =>
  JSON.stringify(tidy(s)) === JSON.stringify(NEUTRAL);

const limit = (v: unknown, lo: number, hi: number, other: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : other;

/** Settings from anywhere, with every number inside its limits and nothing that does nothing. */
export function tidy(s: Partial<Settings>): Settings {
  const out: Settings = { ...NEUTRAL };
  out.exposure = limit(s.exposure, -5, 5, 0);
  for (const key of [
    "highlights",
    "shadows",
    "whites",
    "blacks",
    "contrast",
    "vibrance",
    "saturation",
  ] as const) {
    out[key] = limit(s[key], -100, 100, 0);
  }
  out.sharpen = limit(s.sharpen, 0, 100, NEUTRAL.sharpen);
  out.distortion = s.distortion !== false;
  out.shading = s.shading !== false;
  out.rebuild = s.rebuild !== false;
  out.look = s.look === "flat" ? "flat" : "camera";
  if (s.kelvin !== undefined) out.kelvin = limit(s.kelvin, 2000, 25000, 5500);
  if (s.tint !== undefined) out.tint = limit(s.tint, -150, 150, 0);
  if (s.noise !== undefined) out.noise = limit(s.noise, 0, 100, 0);
  if (s.colourNoise !== undefined) out.colourNoise = limit(s.colourNoise, 0, 100, 0);
  const points = (Array.isArray(s.curve) ? s.curve : [])
    .slice(0, 16)
    .map(([x, y]): [number, number] => [limit(x, 0, 1, 0), limit(y, 0, 1, 0)])
    .sort((a, b) => a[0] - b[0])
    .filter((p, i, all) => i === 0 || p[0] - all[i - 1]![0] > 0.001);
  if (points.length > 1 && points.some(([x, y]) => Math.abs(x - y) > 1e-4)) out.curve = points;
  const hues: NonNullable<Settings["hues"]> = {};
  for (const name of HUES) {
    const h = s.hues?.[name];
    if (!h) continue;
    const own = {
      hue: limit(h.hue, -100, 100, 0),
      saturation: limit(h.saturation, -100, 100, 0),
      light: limit(h.light, -100, 100, 0),
    };
    if (own.hue || own.saturation || own.light) hues[name] = own;
  }
  if (Object.keys(hues).length) out.hues = hues;
  return out;
}
