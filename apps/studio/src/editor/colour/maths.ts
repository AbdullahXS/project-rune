/** Colour arithmetic for the picker: spaces, contrast, shades and harmonies. Pure functions. */
import { blend, contrastRatio, parseColor, type Rgba, toOklab } from "@rune/graphics";

export type { Rgba };

export interface Hsv {
  /** Degrees. */
  h: number;
  /** 0 to 1, like `v`. */
  s: number;
  v: number;
}
export interface Oklch {
  l: number;
  c: number;
  h: number;
}

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const turn = (h: number) => ((h % 360) + 360) % 360;

export function hexOf({ r, g, b, a }: Rgba): string {
  const two = (n: number) =>
    Math.round(clamp(n, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${two(r)}${two(g)}${two(b)}${a < 1 ? two(a * 255) : ""}`;
}

export function toHsv({ r, g, b }: Rgba): Hsv {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const sector =
    d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: turn(sector * 60), s: max === 0 ? 0 : d / max, v: max / 255 };
}

export function fromHsv({ h, s, v }: Hsv, a = 1): Rgba {
  const f = (n: number) => {
    const k = (n + turn(h) / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return { r: f(5), g: f(3), b: f(1), a };
}

/** Hue in degrees, saturation and lightness 0 to 1. */
export function toHsl(c: Rgba): { h: number; s: number; l: number } {
  const { h, s, v } = toHsv(c);
  const l = v * (1 - s / 2);
  return { h, s: l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l };
}

export function toOklch(c: Rgba): Oklch {
  const [l, a, b] = toOklab(c);
  const chroma = Math.hypot(a, b);
  return { l, c: chroma, h: chroma < 1e-4 ? 0 : turn((Math.atan2(b, a) * 180) / Math.PI) };
}

function oklchLinear({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

/** A colour screens cannot show keeps its lightness and hue and gives up some strength. */
export function fromOklch(colour: Oklch, a = 1): Rgba {
  const l = clamp(colour.l);
  const fits = (c: number) =>
    oklchLinear({ l, c, h: colour.h }).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  let c = Math.max(0, colour.c);
  if (!fits(c)) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    c = lo;
  }
  const [r, g, b] = oklchLinear({ l, c, h: colour.h }).map((v) => {
    const x = clamp(v);
    return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  }) as [number, number, number];
  return { r, g, b, a };
}

/** Everything people paste: hex with or without #, colour names, rgb(), hsl(), oklch(). */
export function parseAny(text: string): Rgba | null {
  const t = text.trim().toLowerCase().replace(/;$/, "");
  const ok =
    /^oklch\(\s*([\d.]+)(%?)[\s,]+([\d.]+)[\s,]+(-?[\d.]+)(?:deg)?(?:\s*[/,]\s*([\d.]+)(%?))?\s*\)$/.exec(
      t,
    );
  if (ok) {
    const l = Number(ok[1]) / (ok[2] ? 100 : 1);
    const alpha = ok[5] === undefined ? 1 : Number(ok[5]) / (ok[6] ? 100 : 1);
    return l <= 1 ? fromOklch({ l, c: Number(ok[3]), h: turn(Number(ok[4])) }, clamp(alpha)) : null;
  }
  return parseColor(/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(t) ? `#${t}` : t);
}

// ── readability ───────────────────────────────────────────────────────────────

/** What a picked colour has to be readable against. */
export interface Against {
  /** `text`: the colour is letters on `behind`. `ground`: it is the surface under `text`. */
  role: "text" | "ground";
  /** Every colour that can be behind it (several for a gradient), opaque. */
  behind: Rgba[];
  text?: Rgba | undefined;
  /** The ratio WCAG asks for at this text size. */
  need: number;
}

/** The lowest contrast the colour gives anywhere. */
export function contrastOf(c: Rgba, against: Against): number {
  const ratios = against.behind.map((under) => {
    const ground = against.role === "text" ? under : blend(c, under);
    const letters = against.role === "text" ? c : (against.text ?? c);
    return contrastRatio(blend(letters, ground), ground);
  });
  return ratios.length ? Math.min(...ratios) : 21;
}

/** Large text needs 3 (AAA 4.5), other text 4.5 (AAA 7). */
export function levelOf(ratio: number, need: number): "AAA" | "AA" | null {
  const strict = need <= 3 ? 4.5 : 7;
  return ratio >= strict ? "AAA" : ratio >= need ? "AA" : null;
}

/** The same colour, only as much lighter or darker as reading it needs. */
export function nearestPassing(c: Rgba, against: Against): Rgba | null {
  if (contrastOf(c, against) >= against.need) return c;
  const from = toOklch(c);
  for (let step = 0.004; step <= 1; step += 0.004) {
    for (const dir of from.l > 0.5 ? [-1, 1] : [1, -1]) {
      const l = from.l + step * dir;
      if (l < 0 || l > 1) continue;
      const made = fromOklch({ ...from, l }, c.a);
      // The stored colour is rounded to 8 bits, and that is the one people see.
      const seen = parseColor(hexOf(made)) as Rgba;
      if (contrastOf(seen, against) >= against.need) return seen;
    }
  }
  return null;
}

// ── shades and harmonies ──────────────────────────────────────────────────────

export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const LIGHTNESS = [0.971, 0.936, 0.885, 0.808, 0.704, 0.637, 0.577, 0.505, 0.444, 0.396, 0.258];

export interface Shade {
  name: number;
  hex: string;
  /** The colour the row was made from, unchanged. */
  own: boolean;
}

/** Light to dark in even perceived steps, with the colour itself in its own place. */
export function shadesOf(c: Rgba): Shade[] {
  const from = toOklch(c);
  const at = LIGHTNESS.reduce(
    (best, l, i) =>
      Math.abs(l - from.l) < Math.abs((LIGHTNESS[best] as number) - from.l) ? i : best,
    0,
  );
  return SHADES.map((name, i) => {
    if (i === at) return { name, hex: hexOf({ ...c, a: 1 }), own: true };
    const l = LIGHTNESS[i] as number;
    // Very light and very dark shades carry less colour, or they glare.
    const calm = l > 0.88 ? (1 - l) / 0.12 : l < 0.4 ? 0.4 + (l / 0.4) * 0.6 : 1;
    return { name, hex: hexOf(fromOklch({ l, c: from.c * clamp(calm), h: from.h })), own: false };
  });
}

const HARMONIES = [
  ["Opposite", [0, 180]],
  ["Neighbours", [-30, 0, 30]],
  ["Split", [0, 150, 210]],
  ["Three", [0, 120, 240]],
  ["Four", [0, 90, 180, 270]],
] as const;

/** Colours at fixed angles around the wheel, all equally light to the eye. */
export function harmoniesOf(c: Rgba): { name: string; colours: string[] }[] {
  const from = toOklch(c);
  return HARMONIES.map(([name, angles]) => ({
    name,
    colours: angles.map((a) =>
      a === 0 ? hexOf({ ...c, a: 1 }) : hexOf(fromOklch({ ...from, h: turn(from.h + a) })),
    ),
  }));
}

/** Points of the saturation and brightness field (0 to 1) where text would be too hard to read. */
export function unreadable(
  hue: number,
  alpha: number,
  against: Against,
  columns = 26,
  rows = 15,
): [number, number][] {
  const out: [number, number][] = [];
  for (let x = 0; x < columns; x++) {
    for (let y = 0; y < rows; y++) {
      const s = (x + 0.5) / columns;
      const v = 1 - (y + 0.5) / rows;
      if (contrastOf(fromHsv({ h: hue, s, v }, alpha), against) < against.need) out.push([s, v]);
    }
  }
  return out;
}
