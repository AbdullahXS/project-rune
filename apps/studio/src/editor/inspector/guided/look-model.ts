/** Whole looks for an element, made of the project's own design system. */
import type { NodeType, StyleKey, StyleProps, VisualDNA } from "@rune/document";
import { groundsOf } from "../../colour/palettes.ts";
import { looksFor } from "../../text/balance.ts";
import type { Answer } from "../guided-model.ts";

type Role = NonNullable<VisualDNA["color"][string]["role"]>;
const colour = (dna: VisualDNA, role: Role) => {
  const key = Object.keys(dna.color).find((k) => dna.color[k]?.role === role);
  return key ? { token: `color.${key}` } : undefined;
};

/** Shadows from low to high, as far as the design system has them. */
export function shadowSteps(dna: VisualDNA): { token: string }[] {
  const reach = (key: string) =>
    Math.max(0, ...(dna.shadow[key] ?? []).map((l) => Math.hypot(l.x, l.y) + l.blur / 4));
  return Object.keys(dna.shadow)
    .sort((a, b) => reach(a) - reach(b))
    .map((key) => ({ token: `shadow.${key}` }));
}

const clean = (look: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined)) as StyleProps;

/** The body of a box: its corners, its shadow and its lettering. Its colours are the purpose. */
export function charactersFor(type: NodeType, dna: VisualDNA): Answer[] {
  const shadows = shadowSteps(dna);
  const low = shadows[Math.min(1, shadows.length - 1)];
  const high = shadows.at(-1);
  const list: [string, string, Record<string, unknown>][] =
    type === "button"
      ? [
          ["soft", "Soft", { borderRadius: 10 }],
          ["pill", "Pill", { borderRadius: 9999 }],
          ["sharp", "Sharp", { borderRadius: 0, textTransform: "uppercase", letterSpacing: 0.06 }],
          ["raised", "Raised", { borderRadius: 12, boxShadow: low }],
        ]
      : type === "section" || type === "frame"
        ? [
            ["flat", "Flat", { borderRadius: 0 }],
            ["soft", "Soft", { borderRadius: 16 }],
            ["raised", "Raised", { borderRadius: 16, boxShadow: low }],
            ["floating", "Floating", { borderRadius: 28, boxShadow: high }],
          ]
        : [];
  return list.map(([id, label, look]) => ({ id, label, look: clean(look) }));
}

/** Looks for words and pictures, where colour and form are one decision. */
export function wholeLooks(type: NodeType, dna: VisualDNA, size: number): Answer[] {
  if (type === "text" || type === "heading" || type === "link") {
    const letters = new Map(looksFor(dna, size).map((l) => [l.id, l.look]));
    const make = (id: string, label: string, from: string, more: Record<string, unknown>) => {
      const look = letters.get(from);
      return look ? [{ id, label, look: clean({ ...look, ...more }) }] : [];
    };
    const accent = colour(dna, "accent");
    const boxed = { paddingTop: 8, paddingRight: 16, paddingBottom: 8, paddingLeft: 16 };
    return [
      ...make("clear", "Clear", "headline", { color: colour(dna, "text") }),
      ...make("statement", "Statement", "poster", { color: accent }),
      ...make("quiet", "Quiet", "reading", { color: colour(dna, "muted") }),
      ...make("label", "Small label", "label", { color: accent }),
      ...make("aside", "Aside", "aside", { color: colour(dna, "muted") }),
      ...make("marked", "Marked", "headline", {
        backgroundColor: accent,
        color: colour(dna, "on-accent"),
        borderRadius: 10,
        ...boxed,
      }),
    ];
  }
  if (type === "image") {
    const shadows = shadowSteps(dna);
    const frame = { borderWidth: 10, borderStyle: "solid", borderColor: "#FFFFFF" };
    return (
      [
        ["plain", "Plain", {}],
        ["rounded", "Rounded", { borderRadius: 20 }],
        ["framed", "Framed", { ...frame, boxShadow: shadows[1] ?? shadows[0] }],
        ["floating", "Floating", { borderRadius: 16, boxShadow: shadows.at(-1) }],
        ["circle", "Circle", { borderRadius: 9999, aspectRatio: "1/1", objectFit: "cover" }],
        ["leaf", "Leaf", { borderTopLeftRadius: 64, borderBottomRightRadius: 64 }],
      ] as const
    ).map(([id, label, look]) => ({ id, label, look: clean(look) }));
  }
  return [];
}

/** Every property a set of looks decides; what a look leaves out goes back to nothing. */
export const keysOf = (looks: readonly Answer[]): StyleKey[] => [
  ...new Set(looks.flatMap((l) => Object.keys(l.look) as StyleKey[])),
];

const CORNERS = [0, 6, 12, 20, 9999];

/** Repeatable numbers from a seed, so that a proposal can be tested. */
export function numbers(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A balanced variation: colours that can be read, and form and lettering that belong together. */
export function variation(
  type: NodeType,
  dna: VisualDNA,
  seed: number,
  now: { size: number; letters: Parameters<typeof groundsOf>[1]; holds: boolean },
): StyleProps {
  const next = numbers(seed);
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(next() * list.length)];
  if (type === "text" || type === "heading" || type === "link") {
    return pick(wholeLooks(type, dna, now.size))?.look ?? {};
  }
  if (type === "image") return pick(wholeLooks(type, dna, now.size).slice(1))?.look ?? {};
  const ground = pick(groundsOf(dna, now.holds ? now.letters : null).filter((g) => g.readable));
  const shadow = next() < 0.5 ? pick(shadowSteps(dna)) : undefined;
  const radius = pick(type === "button" ? CORNERS : CORNERS.slice(0, 4)) ?? 0;
  // A raised box needs no line, a flat one may have it.
  const line =
    !shadow && next() < 0.4 && colour(dna, "border")
      ? { borderWidth: 1, borderStyle: "solid", borderColor: colour(dna, "border") }
      : {};
  return clean({ ...ground?.look, borderRadius: radius, boxShadow: shadow, ...line });
}

/** Everything a variation may write, so that the last one leaves nothing behind. */
export const VARIED = [
  "backgroundColor",
  "borderRadius",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
  "borderWidth",
  "borderStyle",
  "borderColor",
  "boxShadow",
] as const satisfies readonly StyleKey[];
