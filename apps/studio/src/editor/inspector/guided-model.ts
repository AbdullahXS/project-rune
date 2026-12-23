/** The Guided screen's questions, answered with values from the project's own design system. */
import type { NodeType, StyleKey, StyleProps, VisualDNA } from "@rune/document";
import { parseColor, toHex } from "@rune/graphics";

export interface Answer {
  id: string;
  label: string;
  look: StyleProps;
}

type Role = NonNullable<VisualDNA["color"][string]["role"]>;

const colour = (dna: VisualDNA, role: Role) => {
  const key = Object.keys(dna.color).find((k) => dna.color[k]?.role === role);
  return key ? { token: `color.${key}` } : undefined;
};
const hexOf = (dna: VisualDNA, role: Role) =>
  Object.values(dna.color).find((c) => c.role === role)?.value;

/** Everything an answer decides. What it does not mention goes back to nothing. */
export const PURPOSE_KEYS = [
  "backgroundColor",
  "color",
  "borderWidth",
  "borderStyle",
  "borderColor",
  "boxShadow",
] as const satisfies readonly StyleKey[];

const clean = (look: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined)) as StyleProps;

/** What the element is for: roles, not looks. */
export function purposesFor(type: NodeType, dna: VisualDNA): Answer[] {
  const accent = colour(dna, "accent");
  const onAccent = colour(dna, "on-accent");
  const text = colour(dna, "text");
  const surface = colour(dna, "surface");
  const border = colour(dna, "border");
  const danger = colour(dna, "danger");
  if (!accent || !text) return [];
  const line = { borderWidth: 1, borderStyle: "solid" };
  if (type === "button") {
    return [
      { id: "main", label: "Main action", look: { backgroundColor: accent, color: onAccent } },
      {
        id: "second",
        label: "Second choice",
        look: { backgroundColor: "transparent", color: text, ...line, borderColor: text },
      },
      { id: "quiet", label: "Quiet", look: { backgroundColor: "transparent", color: accent } },
      ...(danger
        ? [{ id: "danger", label: "Delete", look: { backgroundColor: danger, color: "#FFFFFF" } }]
        : []),
    ].map((a) => ({ ...a, look: clean(a.look) }));
  }
  if (type === "section" || type === "frame") {
    return [
      { id: "plain", label: "Just a group", look: { backgroundColor: "transparent" } },
      { id: "panel", label: "Panel", look: { backgroundColor: surface } },
      {
        id: "card",
        label: "Card",
        look: { backgroundColor: colour(dna, "bg"), ...line, borderColor: border },
      },
      { id: "banner", label: "Banner", look: { backgroundColor: accent, color: onAccent } },
    ].map((a) => ({ ...a, look: clean(a.look) }));
  }
  return [];
}

/** From calm to bold. Empty where the question makes no sense, as for a picture. */
export function prominenceFor(type: NodeType, dna: VisualDNA): Answer[] {
  const accent = colour(dna, "accent");
  if (!accent) return [];
  if (type !== "button" && type !== "section" && type !== "frame") return [];
  const parsed = parseColor(hexOf(dna, "accent") ?? "");
  const tint = (a: number) => (parsed ? toHex({ ...parsed, a }) : undefined);
  const onAccent = colour(dna, "on-accent");
  const [soft, ...more] = Object.keys(dna.shadow);
  const strong = more.at(-1) ?? soft;
  const line = { borderWidth: 1, borderStyle: "solid", borderColor: accent };
  const words = type === "button" ? accent : undefined;
  return [
    { id: "1", label: "Calm", look: { backgroundColor: "transparent", color: words } },
    { id: "2", label: "Light", look: { backgroundColor: tint(0.12), color: words } },
    { id: "3", label: "Clear", look: { backgroundColor: tint(0.12), color: words, ...line } },
    { id: "4", label: "Strong", look: { backgroundColor: accent, color: onAccent } },
    {
      id: "5",
      label: "Bold",
      look: {
        backgroundColor: accent,
        color: onAccent,
        boxShadow: strong ? { token: `shadow.${strong}` } : undefined,
      },
    },
  ].map((a) => ({ ...a, look: clean(a.look) }));
}

/** What tells one answer from another; a shadow or a finer line does not change the purpose. */
export const tellingKeys = (question: "purpose" | "prominence"): readonly StyleKey[] =>
  question === "prominence" ? PURPOSE_KEYS : ["backgroundColor", "color", "borderWidth"];

/** The answer an element already gives, if it is one of them exactly. */
export function answerOf(
  answers: readonly Answer[],
  keys: readonly StyleKey[],
  now: (key: StyleKey) => unknown,
): string | null {
  const plain = (v: unknown) => (v === "transparent" || v === "none" || v === 0 ? undefined : v);
  const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
  return answers.find((a) => keys.every((k) => same(now(k), a.look[k])))?.id ?? null;
}

const PADDING = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;
export type Air = Record<(typeof PADDING)[number] | "gap", number>;
export const airOf = (air: Air) => Math.max(...PADDING.map((k) => air[k]));

/** All spacing together, in proportion: a wide button stays wide, a card stays even. */
export function scaleAir(from: Air, to: number, withGap: boolean): Partial<Air> {
  const now = airOf(from);
  const at = (v: number) => (now > 0 ? Math.round((v * to) / now) : to);
  return {
    ...Object.fromEntries(PADDING.map((k) => [k, at(from[k])])),
    ...(withGap && now > 0 && { gap: at(from.gap) }),
  };
}
