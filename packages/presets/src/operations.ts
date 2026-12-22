import type { Operation, VisualDNA } from "@rune/document";
import { normalizeHex } from "./color.ts";
import type { PaletteRole } from "./palettes.ts";
import type { RadiusPreset, SpacingPreset } from "./spacing.ts";
import type { FontChoice, TypePairing, TypeScalePreset } from "./typography.ts";

type ColorRoleName = "bg" | "surface" | "text" | "muted" | "accent" | "on-accent" | "border";

/** Palette role → existing `color.*` key and schema role (keys match `defaultDNA`). */
const ROLE_MAP: Record<PaletteRole, { key: PaletteRole; role: ColorRoleName }> = {
  bg: { key: "bg", role: "bg" },
  surface: { key: "surface", role: "surface" },
  text: { key: "text", role: "text" },
  muted: { key: "muted", role: "muted" },
  accent: { key: "accent", role: "accent" },
  onAccent: { key: "onAccent", role: "on-accent" },
  border: { key: "border", role: "border" },
};

const ROLE_ORDER = Object.keys(ROLE_MAP) as PaletteRole[];

export const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const upsert = (group: string, key: string, value: unknown): Operation => ({
  type: "token.upsert",
  params: { group, key, value },
});

export function paletteOperations(
  dna: VisualDNA,
  colors: Record<PaletteRole, string>,
): Operation[] {
  const ops: Operation[] = [];
  for (const name of ROLE_ORDER) {
    const { key, role } = ROLE_MAP[name];
    const value = { value: normalizeHex(colors[name]), role };
    if (!sameJson(dna.color[key], value)) ops.push(upsert("color", key, value));
  }
  return ops;
}

/** Canonical weight of each standard text style; unknown styles keep their own weight. */
const STYLE_WEIGHT: Record<string, number> = {
  display: 700,
  h1: 700,
  h2: 700,
  h3: 600,
  body: 400,
  small: 400,
  label: 600,
};

function snapWeight(want: number, available: readonly number[]): number {
  let best = available[0] ?? want;
  for (const w of available) {
    if (Math.abs(w - want) < Math.abs(best - want)) best = w;
  }
  return best;
}

const fontValue = (c: FontChoice) => ({
  family: c.family,
  source: "google" as const,
  weights: [...c.weights],
  fallback: c.fallback,
});

export function typePairingOperations(dna: VisualDNA, pairing: TypePairing): Operation[] {
  const next: Record<string, FontChoice | undefined> = {
    display: pairing.display,
    body: pairing.body,
    mono: pairing.mono,
  };
  const ops: Operation[] = [];
  const weightsOf: Record<string, readonly number[]> = {};
  for (const [key, font] of Object.entries(dna.font)) weightsOf[key] = font.weights;
  for (const [key, choice] of Object.entries(next)) {
    if (!choice) continue;
    weightsOf[key] = choice.weights;
    const value = fontValue(choice);
    if (!sameJson(dna.font[key], value)) ops.push(upsert("font", key, value));
  }
  for (const [key, style] of Object.entries(dna.text)) {
    const available = weightsOf[style.font];
    if (!available) continue;
    const weight = snapWeight(STYLE_WEIGHT[key] ?? style.weight, available);
    if (weight !== style.weight) ops.push(upsert("text", key, { ...style, weight }));
  }
  return ops;
}

const STYLE_LINE_HEIGHT = {
  display: 1.05,
  h1: 1.1,
  h2: 1.15,
  h3: 1.25,
  body: 1.6,
  small: 1.5,
  label: 1.4,
} as const;

/** Modular scale sizes (px): body = base, headings = base × ratio^2…^5, small/label step down. */
export function scaleSizes(scale: TypeScalePreset): Record<keyof typeof STYLE_LINE_HEIGHT, number> {
  const { ratio, baseSize: b } = scale;
  const px = (v: number) => Math.min(400, Math.max(6, Math.round(v)));
  return {
    display: px(b * ratio ** 5),
    h1: px(b * ratio ** 4),
    h2: px(b * ratio ** 3),
    h3: px(b * ratio ** 2),
    body: px(b),
    small: px(Math.max(12, b * 0.85)),
    label: px(Math.max(11, b * 0.78)),
  };
}

export function typeScaleOperations(dna: VisualDNA, scale: TypeScalePreset): Operation[] {
  const sizes = scaleSizes(scale);
  const fontKeys = Object.keys(dna.font);
  const ops: Operation[] = [];
  for (const name of Object.keys(STYLE_LINE_HEIGHT) as (keyof typeof STYLE_LINE_HEIGHT)[]) {
    const existing = dna.text[name];
    const heading = name === "display" || name.startsWith("h");
    const fallbackFont = heading ? "display" : "body";
    const font = existing?.font ?? (dna.font[fallbackFont] ? fallbackFont : fontKeys[0]);
    if (font === undefined) continue;
    const base = existing ?? { font, weight: STYLE_WEIGHT[name] ?? 400, size: 0, lineHeight: 1 };
    const value = { ...base, font, size: sizes[name], lineHeight: STYLE_LINE_HEIGHT[name] };
    if (!sameJson(existing, value)) ops.push(upsert("text", name, value));
  }
  return ops;
}

const SPACE_STEPS = { xs: 1, sm: 2, md: 4, lg: 6, xl: 8, xxl: 12, xxxl: 16, huge: 24 } as const;

export function spacingOperations(dna: VisualDNA, preset: SpacingPreset): Operation[] {
  const ops: Operation[] = [];
  for (const [key, mult] of Object.entries(SPACE_STEPS)) {
    const value = mult * preset.base;
    if (dna.space[key] !== value) ops.push(upsert("space", key, value));
  }
  const layout = {
    gutter: 6 * preset.base,
    sectionPadding: {
      desktop: 24 * preset.base,
      tablet: 18 * preset.base,
      mobile: 14 * preset.base,
    },
  };
  if (
    !sameJson(dna.layout.gutter, layout.gutter) ||
    !sameJson(dna.layout.sectionPadding, layout.sectionPadding)
  ) {
    ops.push({ type: "dna.update", params: { layout } });
  }
  return ops;
}

export function radiusOperations(dna: VisualDNA, preset: RadiusPreset): Operation[] {
  const ops: Operation[] = [];
  for (const [key, value] of Object.entries(preset.values)) {
    if (dna.radius[key] !== value) ops.push(upsert("radius", key, value));
  }
  const cornerStyle = preset.id === "sharp" ? "sharp" : "rounded";
  if (dna.illustration.cornerStyle !== cornerStyle) {
    ops.push({ type: "dna.update", params: { illustration: { cornerStyle } } });
  }
  return ops;
}
