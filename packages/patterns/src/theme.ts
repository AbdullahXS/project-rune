import { defaultDNA, type VisualDNA } from "@rune/document";
import {
  contrastRatio,
  type FontChoice,
  PALETTES,
  type PaletteRole,
  paletteFromBrandColor,
  TYPE_PAIRINGS,
} from "@rune/presets";

export type Mode = "light" | "dark";
export type Colors = Record<PaletteRole, string>;

/** A template's own identity: a palette, a second "pop" colour and a type pairing. */
export interface Look {
  colors: Colors;
  /** Hand-picked palette for the other appearance. Derived from the accent when absent. */
  alt?: Colors;
  pop: string;
  pairing: string;
  /** Corner radius of cards, in px. */
  radius?: number;
}

/** What the person chose in the New project dialog. Every field is optional. */
export interface LookOptions {
  paletteId?: string | undefined;
  pairingId?: string | undefined;
  kit?: { id: string; dna: VisualDNA; syncedAt: string } | undefined;
  mode?: Mode | undefined;
}

export interface Theme {
  mode: Mode;
  colors: Colors & { pop: string };
  fonts: { display: FontChoice; body: FontChoice; mono: FontChoice };
  radius: number;
  source?: { brandKitId: string; syncedAt: string } | undefined;
}

/** Seven colours in palette order: bg, surface, text, muted, accent, onAccent, border. */
export const colors = (
  bg: string,
  surface: string,
  text: string,
  muted: string,
  accent: string,
  onAccent: string,
  border: string,
): Colors => ({ bg, surface, text, muted, accent, onAccent, border });

export const modeOf = (c: Colors): Mode =>
  contrastRatio(c.bg, "#000000") > contrastRatio(c.bg, "#FFFFFF") ? "light" : "dark";

/** Rotates the hue of a #RRGGBB colour, keeping saturation and lightness. */
export function rotateHue(hex: string, degrees: number): string {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(
    (i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = (h * 60 + degrees + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [rr, gg, bb] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return `#${[rr, gg, bb]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`.toUpperCase();
}

const pairing = (id: string) => TYPE_PAIRINGS.find((p) => p.id === id) ?? TYPE_PAIRINGS[0]!;

function kitColors(dna: VisualDNA): Colors | null {
  const role = (name: string) => Object.values(dna.color).find((c) => c.role === name)?.value;
  const bg = role("bg");
  const text = role("text");
  const accent = role("accent");
  if (!bg || !text || !accent) return null;
  return {
    bg,
    text,
    accent,
    surface: role("surface") ?? bg,
    muted: role("muted") ?? text,
    onAccent:
      role("on-accent") ??
      (contrastRatio("#FFFFFF", accent) >= contrastRatio("#000000", accent)
        ? "#FFFFFF"
        : "#000000"),
    border: role("border") ?? role("muted") ?? text,
  };
}

/** Kit colours win over a chosen palette, which wins over the template's own. */
export function resolveTheme(look: Look, options: LookOptions = {}): Theme {
  const kit = options.kit && kitColors(options.kit.dna);
  const preset = options.paletteId ? PALETTES.find((p) => p.id === options.paletteId) : undefined;
  let base: Colors = kit || preset?.colors || look.colors;
  const own = !kit && !preset;
  if (options.mode && modeOf(base) !== options.mode) {
    base = own && look.alt ? look.alt : paletteFromBrandColor(base.accent, options.mode);
  }
  const pop = own ? look.pop : rotateHue(base.accent, 150);

  const pair = pairing(options.pairingId ?? look.pairing);
  const fonts = {
    display: pair.display,
    body: pair.body,
    mono: pair.mono ?? { family: "JetBrains Mono", weights: [400], fallback: "monospace" as const },
  };
  // Uploaded kit fonts need their files, which a new project does not have yet.
  if (options.kit && !options.pairingId) {
    for (const key of ["display", "body", "mono"] as const) {
      const font = options.kit.dna.font[key];
      if (font && font.source === "google" && font.fallback !== "system-ui") {
        fonts[key] = { family: font.family, weights: font.weights, fallback: font.fallback };
      }
    }
  }
  return {
    mode: modeOf(base),
    colors: { ...base, pop },
    fonts,
    radius: look.radius ?? 16,
    ...(options.kit && {
      source: { brandKitId: options.kit.id, syncedAt: options.kit.syncedAt },
    }),
  };
}

/** The weight a font really has that is closest to the wanted one. */
export const nearestWeight = (want: number, font: FontChoice): number =>
  font.weights.reduce((best, w) => (Math.abs(w - want) < Math.abs(best - want) ? w : best));

/** A full Visual DNA for a theme: the project's colours, type and radius as editable tokens. */
export function buildDNA(theme: Theme): VisualDNA {
  const dna = defaultDNA();
  const roles = {
    bg: "bg",
    surface: "surface",
    text: "text",
    muted: "muted",
    accent: "accent",
    onAccent: "on-accent",
    border: "border",
  } as const;
  for (const [key, role] of Object.entries(roles)) {
    dna.color[key] = { value: theme.colors[key as keyof typeof roles], role };
  }
  dna.color.pop = { value: theme.colors.pop, role: "other" };
  for (const key of ["display", "body", "mono"] as const) {
    const font = theme.fonts[key];
    dna.font[key] = {
      family: font.family,
      source: "google",
      weights: [...font.weights],
      fallback: font.fallback,
    };
  }
  for (const style of Object.values(dna.text)) {
    const font = theme.fonts[style.font === "display" ? "display" : "body"];
    style.weight = nearestWeight(style.weight, font);
  }
  dna.radius = {
    none: 0,
    sm: Math.round(theme.radius / 2),
    md: Math.round(theme.radius * 0.75),
    lg: theme.radius,
    full: 9999,
  };
  if (theme.source) dna.source = { ...theme.source };
  return dna;
}
