import {
  MODE_VALUE_SCHEMAS,
  type ModeGroup,
  type RuneDocument,
  type VisualDNA,
} from "@rune/document";
import { compileTokens } from "./tokens-css.ts";

type Token = { $type?: string; $value: unknown };

const px = (n: number) => ({ value: n, unit: "px" });
const ms = (n: number) => ({ value: n, unit: "ms" });

/** The form the finished standard asks for, with the hex value for programs that read only that. */
function colour(hex: string) {
  const long = hex.length < 6 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
  const part = (at: number) => Number.parseInt(long.slice(at, at + 2), 16) / 255;
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return {
    colorSpace: "srgb",
    components: [1, 3, 5].map((at) => round(part(at))),
    ...(long.length === 9 && { alpha: round(part(7)) }),
    hex: long.slice(0, 7).toLowerCase(),
  };
}

const group = <T>(type: string, record: Record<string, T>, value: (v: T) => unknown) => ({
  $type: type,
  ...Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key): [string, Token] => [key, { $value: value(record[key] as T) }]),
  ),
});

type Text = VisualDNA["text"][string];
type Shadow = VisualDNA["shadow"][string];

/** Every group of tokens: its type in the standard, and one value as the standard writes it. */
const WRITERS = {
  color: ["color", colour],
  space: ["dimension", px],
  radius: ["dimension", px],
  shadow: [
    "shadow",
    (layers: Shadow) =>
      layers.map((l) => ({
        color: colour(l.color),
        offsetX: px(l.x),
        offsetY: px(l.y),
        blur: px(l.blur),
        spread: px(l.spread),
        ...(l.inset && { inset: true }),
      })),
  ],
  text: [
    "typography",
    (t: Text) => ({
      fontFamily: `{font.${t.font}}`,
      fontSize: px(t.size),
      fontWeight: t.weight,
      lineHeight: t.lineHeight,
      // DTCG wants an absolute dimension; Rune stores letter spacing in em.
      letterSpacing: px(Math.round((t.letterSpacing ?? 0) * t.size * 1000) / 1000),
    }),
  ],
  duration: ["duration", ms],
  easing: ["cubicBezier", (e: VisualDNA["easing"][string]) => e],
} as const;

const tokensOf = (dna: VisualDNA) => ({
  color: group("color", dna.color, (c) => colour(c.value)),
  space: group(WRITERS.space[0], dna.space, WRITERS.space[1]),
  radius: group(WRITERS.radius[0], dna.radius, WRITERS.radius[1]),
  shadow: group(WRITERS.shadow[0], dna.shadow, WRITERS.shadow[1]),
  font: group("fontFamily", dna.font, (f) => [f.family, f.fallback]),
  text: group(WRITERS.text[0], dna.text, WRITERS.text[1]),
  duration: group(WRITERS.duration[0], dna.duration, WRITERS.duration[1]),
  easing: group(WRITERS.easing[0], dna.easing, WRITERS.easing[1]),
});

/** Visual DNA as CSS custom properties and as W3C Design Tokens (DTCG) JSON. */
export function exportTokens(dna: VisualDNA): { css: string; json: string } {
  return {
    css: `${compileTokens(dna)}\n`,
    json: `${JSON.stringify(tokensOf(dna), null, 2)}\n`,
  };
}

function modeTokens(values: ModeGroup["modes"][number]["values"]) {
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(MODE_VALUE_SCHEMAS) as (keyof typeof MODE_VALUE_SCHEMAS)[]) {
    const varied = values[name] as Record<string, never> | undefined;
    if (!varied || !Object.keys(varied).length) continue;
    out[name] =
      name === "font"
        ? group("fontFamily", varied, (key) => `{font.${key}}`)
        : group(WRITERS[name][0], varied, WRITERS[name][1] as (v: never) => unknown);
  }
  return out;
}

const free = (taken: object, wanted: string) => {
  let name = wanted;
  for (let i = 2; Object.hasOwn(taken, name); i++) name = `${wanted} ${i}`;
  return name;
};

/** Tokens with their modes in one file, as the resolver module of the standard (2025.10) has it. */
export function exportResolver(doc: Pick<RuneDocument, "dna" | "modeGroups">): string | null {
  const modifiers: Record<string, unknown> = {};
  for (const { name, modes } of Object.values(doc.modeGroups ?? {})) {
    // The standard has no modifier with a single context.
    if (modes.length < 2) continue;
    const contexts: Record<string, unknown[]> = {};
    for (const [i, mode] of modes.entries()) {
      const values = modeTokens(mode.values);
      contexts[free(contexts, mode.name)] = i === 0 || !Object.keys(values).length ? [] : [values];
    }
    modifiers[free(modifiers, name)] = { contexts, default: modes[0]!.name };
  }
  if (!Object.keys(modifiers).length) return null;
  const file = {
    $schema: "https://www.designtokens.org/schemas/2025.10/resolver.json",
    version: "2025.10",
    sets: { base: { sources: [tokensOf(doc.dna)] } },
    modifiers,
    resolutionOrder: [
      { $ref: "#/sets/base" },
      ...Object.keys(modifiers).map((name) => ({ $ref: `#/modifiers/${pointer(name)}` })),
    ],
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A name as a part of a JSON pointer. */
const pointer = (name: string) => name.replace(/~/g, "~0").replace(/\//g, "~1");
