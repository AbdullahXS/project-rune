/**
 * The other theme of a design system: dark for a light one, light for a dark one. Lightness is
 * turned round in OKLab, which keeps hues, and every colour that is read is then moved just far
 * enough to be readable on the new grounds. Turning colours round alone leaves many unreadable.
 */
import type { VisualDNA } from "@rune/document";
import { parseColor } from "@rune/graphics";
import {
  type Against,
  contrastOf,
  fromOklch,
  hexOf,
  nearestPassing,
  type Rgba,
  toOklch,
} from "../colour/maths.ts";

const READ = 4.5;
const FALLBACK: Rgba = { r: 128, g: 128, b: 128, a: 1 };
const of = (value: string) => parseColor(value) ?? FALLBACK;

export const isDark = (dna: VisualDNA): boolean => {
  const ground = Object.values(dna.color).find((c) => c.role === "bg")?.value ?? "#ffffff";
  return toOklch(of(ground)).l < 0.5;
};

export function otherTheme(dna: VisualDNA): Record<string, string> {
  const toDark = !isDark(dna);
  const colours = Object.entries(dna.color).map(([key, c]) => ({
    key,
    role: c.role,
    was: of(c.value),
  }));
  const base = colours.find((c) => c.role === "bg")?.was ?? of(toDark ? "#ffffff" : "#000000");
  const from = toOklch(base).l;
  // Steps between grounds are harder to see in the dark, so they grow there and shrink in the light.
  const spread = toDark ? 1.6 : 0.6;
  const start = toDark ? 0.17 : 0.99;
  const turned = (was: Rgba) => {
    const c = toOklch(was);
    const l = start + (toDark ? 1 : -1) * Math.abs(c.l - from) * spread;
    return { ...c, l: Math.min(0.98, Math.max(0.1, l)) };
  };
  const out = new Map<string, Rgba>();
  const grounds: Rgba[] = [];
  for (const { key, role, was } of colours) {
    if (role !== "bg" && role !== "surface") continue;
    const next = turned(was);
    // Stored colours have 8 bits; what is read on them is checked against those.
    const made = of(hexOf(fromOklch({ ...next, c: Math.min(next.c, 0.04) }, was.a)));
    out.set(key, made);
    grounds.push(made);
  }
  if (grounds.length === 0) grounds.push(fromOklch({ ...toOklch(base), l: start }));
  const readable = (c: Rgba, behind: Rgba[]): Rgba => {
    const against: Against = { role: "text", behind, need: READ };
    return nearestPassing(c, against) ?? of(toDark ? "#ffffff" : "#000000");
  };
  for (const { key, role, was } of colours) {
    if (out.has(key) || role === "on-accent") continue;
    const c = toOklch(was);
    if (role === "text") {
      const l = toDark ? 0.95 : 0.2;
      out.set(key, readable(fromOklch({ ...c, l, c: Math.min(c.c, 0.02) }), grounds));
    } else if (role === "muted") {
      out.set(key, readable(fromOklch({ ...c, l: toDark ? 0.7 : 0.5 }), grounds));
    } else if (role === "border") out.set(key, fromOklch(turned(was), was.a));
    else if (role && role !== "other") out.set(key, readable(was, grounds));
    // Colours without a task: greys turn round, the others are pictures and marks and stay.
    else if (c.c < 0.04) out.set(key, fromOklch(turned(was), was.a));
  }
  const accents = colours.flatMap((c) => (c.role === "accent" ? (out.get(c.key) ?? []) : []));
  for (const { key, role, was } of colours) {
    if (role !== "on-accent" || accents.length === 0) continue;
    const against: Against = { role: "text", behind: accents, need: READ };
    // Against some middling colours only pure black is enough.
    const choices = [was, of("#ffffff"), of("#0b0c0f"), of("#000000")];
    const passing = choices.find((c) => contrastOf(c, against) >= READ);
    const best = choices.toSorted((a, b) => contrastOf(b, against) - contrastOf(a, against))[0];
    out.set(key, passing ?? (best as Rgba));
  }
  const changed = colours.flatMap(({ key, was }) => {
    const next = out.get(key);
    return next && hexOf(next) !== hexOf(was) ? [[key, hexOf(next)] as const] : [];
  });
  return Object.fromEntries(changed);
}
