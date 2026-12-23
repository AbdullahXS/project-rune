import type { VisualDNA } from "@rune/document";
import { compileTokens } from "./tokens-css.ts";

type Token = { $type?: string; $value: unknown };

const px = (n: number) => ({ value: n, unit: "px" });
const ms = (n: number) => ({ value: n, unit: "ms" });

const group = <T>(type: string, record: Record<string, T>, value: (v: T) => unknown) => ({
  $type: type,
  ...Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key): [string, Token] => [key, { $value: value(record[key] as T) }]),
  ),
});

/** Visual DNA as CSS custom properties and as W3C Design Tokens (DTCG) JSON. */
export function exportTokens(dna: VisualDNA): { css: string; json: string } {
  const tokens = {
    color: group("color", dna.color, (c) => c.value),
    space: group("dimension", dna.space, px),
    radius: group("dimension", dna.radius, px),
    shadow: group("shadow", dna.shadow, (layers) =>
      layers.map((l) => ({
        color: l.color,
        offsetX: px(l.x),
        offsetY: px(l.y),
        blur: px(l.blur),
        spread: px(l.spread),
        ...(l.inset && { inset: true }),
      })),
    ),
    font: group("fontFamily", dna.font, (f) => [f.family, f.fallback]),
    text: group("typography", dna.text, (t) => ({
      fontFamily: `{font.${t.font}}`,
      fontSize: px(t.size),
      fontWeight: t.weight,
      lineHeight: t.lineHeight,
      // DTCG wants an absolute dimension; Rune stores letter spacing in em.
      letterSpacing: px(Math.round((t.letterSpacing ?? 0) * t.size * 1000) / 1000),
    })),
    duration: group("duration", dna.duration, ms),
    easing: group("cubicBezier", dna.easing, (e) => e),
  };
  return { css: `${compileTokens(dna)}\n`, json: `${JSON.stringify(tokens, null, 2)}\n` };
}
