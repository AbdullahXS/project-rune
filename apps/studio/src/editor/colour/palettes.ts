/** Colours of the design system as grounds, each with letters that go on it. */
import type { StyleProps, VisualDNA } from "@rune/document";
import { contrastOf, parseAny, type Rgba } from "./maths.ts";

export interface Ground {
  key: string;
  look: StyleProps;
  /** The words on it reach the contrast that reading needs. */
  readable: boolean;
}

/** `letters` are the colours of the words inside, which keep them; null when the words may change. */
export function groundsOf(dna: VisualDNA, letters: readonly Rgba[] | null): Ground[] {
  const colours = Object.entries(dna.color).flatMap(([key, t]) => {
    const rgba = parseAny(t.value);
    return rgba && rgba.a === 1 ? [{ key, rgba, role: t.role }] : [];
  });
  return colours.flatMap(({ key, rgba, role }) => {
    if (role === "on-accent" || role === "border") return [];
    const ratio = (c: Rgba) => contrastOf(c, { role: "text", behind: [rgba], need: 4.5 });
    const ground: StyleProps = { backgroundColor: { token: `color.${key}` } };
    if (letters) return [{ key, look: ground, readable: letters.every((l) => ratio(l) >= 4.5) }];
    const best = colours
      .filter((c) => c.key !== key)
      .map((c) => ({
        key: c.key,
        ratio: ratio(c.rgba),
        // The pair the design system means to be together comes first.
        meant: Number(role === "accent" ? c.role === "on-accent" : c.role === "text"),
      }))
      .sort(
        (a, b) =>
          Number(b.ratio >= 4.5) - Number(a.ratio >= 4.5) || b.meant - a.meant || b.ratio - a.ratio,
      )[0];
    if (!best) return [];
    const look = { ...ground, color: { token: `color.${best.key}` } };
    return [{ key, look, readable: best.ratio >= 4.5 }];
  });
}
