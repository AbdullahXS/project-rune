/** Palettes from one colour or from a picture, and pairs that can be read on one another. */
import { contrastRatio, hexToOklch, oklchToHex } from "@rune/presets";

/** A recipe colour: a six-figure hex or a `color.<key>` token. Anything else becomes grey. */
export function parseColor(value: string): string {
  if (/^#[0-9a-fA-F]{6}$/.test(value) || /^color\.[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value))
    return value;
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])/.exec(value);
  if (/^#[0-9a-fA-F]{8}$/.test(value)) return value.slice(0, 7);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : "#808080";
}

export const HARMONIES = [
  ["analogous", "Neighbours"],
  ["complement", "Opposites"],
  ["triad", "Triad"],
  ["split", "Split opposites"],
  ["mono", "One hue"],
] as const;
export type Harmony = (typeof HARMONIES)[number][0];

const HUES: Record<Harmony, number[]> = {
  analogous: [0, 30, -30, 60],
  complement: [0, 180, 20, 200],
  triad: [0, 120, 240, 60],
  split: [0, 150, 210, 30],
  mono: [0, 0, 0, 0],
};

/** Five colours: a quiet ground, then four inks. The first ink is the seed colour. */
export function palette(seedColor: string, harmony: Harmony = "analogous", dark = false): string[] {
  const base = hexToOklch(seedColor);
  const ground = oklchToHex({ l: dark ? 0.2 : 0.96, c: Math.min(0.03, base.c * 0.2), h: base.h });
  const inks = HUES[harmony].map((turn, i) => {
    if (i === 0) return oklchToHex(base);
    const lightness =
      harmony === "mono"
        ? [0.38, 0.6, 0.78][i - 1]!
        : Math.min(0.85, Math.max(0.35, base.l + [0.14, -0.16, 0.22][i - 1]!));
    return oklchToHex({ l: lightness, c: Math.max(0.04, base.c), h: (base.h + turn + 360) % 360 });
  });
  return [ground, ...inks];
}

/** The strongest distinct colours of a picture, most common first. */
export function paletteFromPixels(data: Uint8ClampedArray | Uint8Array, count = 5): string[] {
  const bins = new Map<number, [number, number, number, number]>();
  const step = Math.max(1, Math.floor(data.length / 4 / 20000)) * 4;
  for (let i = 0; i + 3 < data.length; i += step) {
    if (data[i + 3]! < 128) continue;
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0] += r;
    bin[1] += g;
    bin[2] += b;
    bin[3]++;
    bins.set(key, bin);
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0").toUpperCase();
  const found = [...bins.values()]
    .sort((a, b) => b[3] - a[3])
    .map(([r, g, b, n]) => `#${hex(r / n)}${hex(g / n)}${hex(b / n)}`);
  const out: string[] = [];
  const distance = (a: string, b: string) => {
    const [p, q] = [hexToOklch(a), hexToOklch(b)];
    const rad = Math.PI / 180;
    return Math.hypot(
      p.l - q.l,
      p.c * Math.cos(p.h * rad) - q.c * Math.cos(q.h * rad),
      p.c * Math.sin(p.h * rad) - q.c * Math.sin(q.h * rad),
    );
  };
  // Looser each time round, so a picture of few hues still fills the palette.
  for (const min of [0.16, 0.08, 0.02]) {
    for (const c of found) {
      if (out.length >= count) return out;
      if (out.every((o) => distance(o, c) >= min)) out.push(c);
    }
  }
  return out;
}

/** Why a camera may not read a code in these colours (ground first), or null when it will. */
export function codeProblem([ground = "#FFFFFF", ink = "#111111"]: readonly string[]) {
  if (contrastRatio(ground, "#000000") < contrastRatio(ink, "#000000"))
    return "Many cameras cannot read a light code on a dark ground.";
  if (contrastRatio(ground, ink) < 4) return "The colours are too close for many cameras.";
  return null;
}

/** Text and ground pairs from a list that meet WCAG contrast for body text, strongest first. */
export function contrastPairs(colors: readonly string[], minimum = 4.5) {
  const pool = [...new Set([...colors, "#FFFFFF", "#111111"])];
  const pairs: { text: string; ground: string; ratio: number }[] = [];
  for (const ground of colors) {
    for (const text of pool) {
      const ratio = contrastRatio(text, ground);
      if (text !== ground && ratio >= minimum) pairs.push({ text, ground, ratio });
    }
  }
  return pairs.sort((a, b) => b.ratio - a.ratio);
}
