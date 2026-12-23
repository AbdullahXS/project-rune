/** What an element looks like under the pointer, with keyboard focus, pressed and disabled. */
import {
  isTokenRef,
  type NodeType,
  type Operation,
  type RuneNode,
  resolveToken,
  STYLE_STATES,
  type StyleKey,
  type StyleProps,
  type StyleState,
  type StyleTarget,
  TRANSITION_PROPERTIES,
  type VisualDNA,
} from "@rune/document";
import { blend, contrastRatio, parseColor, type Rgba, toHex, toOklab } from "@rune/graphics";
import type { Viewport } from "../../../store/editor-store.ts";
import { resolveStyleValue, resolveTarget } from "../style-target.ts";

export const STATE_LABEL: Record<StyleState | "normal", string> = {
  normal: "Normal",
  hover: "Hover",
  focus: "Focus",
  pressed: "Pressed",
  disabled: "Disabled",
};

/** Only what can really happen: text is never focused, and only a button can be switched off. */
export function statesFor(type: NodeType): StyleState[] {
  if (type === "root") return [];
  if (type === "button") return ["hover", "pressed", "focus", "disabled"];
  return type === "link" ? ["hover", "pressed", "focus"] : ["hover", "pressed"];
}

export const isState = (target: StyleTarget): target is StyleState =>
  (STYLE_STATES as readonly string[]).includes(target);

export interface Difference {
  key: StyleKey;
  from: unknown;
  to: unknown;
}

/** Everything a state or a smaller screen changes, against what applies without it. */
export function differences(
  node: Pick<RuneNode, "style">,
  target: StyleTarget,
  viewport: Viewport,
): Difference[] {
  if (target === "base") return [];
  const { [target]: own, ...rest } = node.style;
  const under = isState(target) ? resolveTarget(viewport, null) : target;
  return (Object.keys(own ?? {}) as StyleKey[]).map((key) => ({
    key,
    from: resolveStyleValue(rest, key, under, viewport).value,
    to: own?.[key],
  }));
}

/** Replaces one target's values with exactly `next`. */
export function replaceTarget(
  node: Pick<RuneNode, "id" | "style">,
  target: StyleTarget,
  next: StyleProps,
): Operation | null {
  const unset = Object.keys(node.style[target] ?? {}).filter((k) => !Object.hasOwn(next, k));
  if (unset.length === 0 && Object.keys(next).length === 0) return null;
  return {
    type: "node.updateStyle",
    params: { nodeId: node.id, target, set: next, ...(unset.length > 0 && { unset }) },
  };
}

// ── ready-made sets ───────────────────────────────────────────────────────────

/** What the element shows now, as the browser computed it. */
export interface Look {
  /** Its own fill, or null when it has none. */
  fill: string | null;
  text: string;
  /** What is behind it. */
  behind: string;
  accent: string;
  hasText: boolean;
}

export interface StateSet {
  id: string;
  label: string;
  styles: Partial<Record<StyleState, StyleProps>>;
}

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const read = (colour: string, fallback: Rgba) => parseColor(colour) ?? fallback;
const mix = (top: Rgba, under: Rgba, amount: number) => blend({ ...top, a: amount }, under);

/**
 * The fill moved towards black or white. The side is the one that keeps the text readable, so no
 * state ever reads worse than it has to.
 */
export function shifted(fill: Rgba, text: Rgba | null, amount: number): Rgba {
  const darker = mix(BLACK, fill, amount);
  const lighter = mix(WHITE, fill, amount);
  if (text) return contrastRatio(darker, text) >= contrastRatio(lighter, text) ? darker : lighter;
  return toOklab(fill)[0] > 0.35 ? darker : lighter;
}

const ring = (behind: Rgba, accent: Rgba): StyleProps => {
  // The ring has to stand out from what is behind it.
  const colour =
    contrastRatio(accent, behind) >= 3
      ? accent
      : contrastRatio(BLACK, behind) > contrastRatio(WHITE, behind)
        ? BLACK
        : WHITE;
  return {
    boxShadow: [
      { x: 0, y: 0, blur: 0, spread: 2, color: toHex({ ...behind, a: 1 }) },
      { x: 0, y: 0, blur: 0, spread: 4, color: toHex(colour) },
    ],
  };
};

export function stateSets(look: Look, states: readonly StyleState[]): StateSet[] {
  const behind = { ...read(look.behind, WHITE), a: 1 };
  const own = look.fill ? parseColor(look.fill) : null;
  const fill = own && own.a > 0 ? blend(own, behind) : null;
  const text = blend(read(look.text, BLACK), behind);
  const accent = blend(read(look.accent, BLACK), behind);
  const words = look.hasText ? text : null;
  // Without a fill the states tint what is behind it, in the colour of the text.
  const tint = (amount: number) =>
    toHex(fill ? shifted(fill, words, amount) : { ...text, a: Math.round(amount * 80) / 100 });
  const strong = fill ?? text;
  const over = contrastRatio(strong, WHITE) >= contrastRatio(strong, BLACK) ? "#FFFFFF" : "#000000";
  const glow = toHex({ ...strong, a: 0.35 });
  const shared: Partial<Record<StyleState, StyleProps>> = {
    focus: ring(behind, fill ? strong : accent),
    disabled: { opacity: 0.4 },
  };
  const sets: StateSet[] = [
    {
      id: "soft",
      label: "Soft",
      styles: {
        hover: { backgroundColor: tint(0.1) },
        pressed: { backgroundColor: tint(0.2) },
        ...shared,
      },
    },
    {
      id: "lift",
      label: "Lift",
      styles: {
        hover: {
          transform: { translateY: -3 },
          boxShadow: [
            { x: 0, y: 10, blur: 24, spread: -6, color: toHex({ ...BLACK, a: 0.28 }) },
            { x: 0, y: 2, blur: 6, spread: 0, color: toHex({ ...BLACK, a: 0.12 }) },
          ],
        },
        pressed: { transform: { translateY: 0, scale: 0.98 }, boxShadow: "none" },
        ...shared,
      },
    },
    {
      id: "press",
      label: "Press",
      styles: {
        hover: { transform: { scale: 1.03 } },
        pressed: {
          transform: { scale: 0.96 },
          ...(fill && { backgroundColor: tint(0.12) }),
        },
        ...shared,
      },
    },
    fill
      ? {
          id: "glow",
          label: "Glow",
          styles: {
            hover: { boxShadow: [{ x: 0, y: 0, blur: 28, spread: 2, color: glow }] },
            pressed: {
              backgroundColor: tint(0.14),
              boxShadow: [{ x: 0, y: 0, blur: 12, spread: 0, color: glow }],
            },
            ...shared,
          },
        }
      : {
          id: "invert",
          label: "Invert",
          styles: {
            hover: { backgroundColor: toHex(text), ...(words && { color: over }) },
            pressed: {
              backgroundColor: toHex(shifted(text, read(over, WHITE), 0.2)),
              ...(words && { color: over }),
            },
            ...shared,
          },
        },
  ];
  return sets.map((set) => ({
    ...set,
    styles: Object.fromEntries(
      Object.entries(set.styles).filter(([s]) => states.includes(s as StyleState)),
    ),
  }));
}

// ── transition ────────────────────────────────────────────────────────────────

export type Transition = NonNullable<StyleProps["transition"]>[number];
export type Curve = [number, number, number, number];
export const DEFAULT_CURVE: Curve = [0.2, 0, 0, 1];

const KEYWORDS: Record<string, Curve> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** The four numbers behind a keyword, a token or a curve of the element's own. */
export function curveOf(easing: unknown, dna: VisualDNA): Curve {
  if (Array.isArray(easing)) return easing as Curve;
  if (typeof easing === "string") return KEYWORDS[easing] ?? DEFAULT_CURVE;
  if (isTokenRef(easing)) return (resolveToken(dna, easing.token) as Curve) ?? DEFAULT_CURVE;
  return DEFAULT_CURVE;
}

export function durationOf(duration: unknown, dna: VisualDNA): number {
  if (typeof duration === "number") return duration;
  if (isTokenRef(duration)) return Number(resolveToken(dna, duration.token) ?? 200);
  return 200;
}

/** Everything a state can change, moving together. */
export const transitionOf = (
  duration: Transition["duration"],
  easing: Transition["easing"],
): Transition[] => TRANSITION_PROPERTIES.map((property) => ({ property, duration, easing }));

/** Applies a whole set at once. A transition the element already has is kept. */
export function applySet(node: RuneNode, set: StateSet | null): Operation[] {
  const ops = statesFor(node.type).flatMap(
    (state) => replaceTarget(node, state, set?.styles[state] ?? {}) ?? [],
  );
  if (set && !node.style.base.transition) {
    ops.push({
      type: "node.updateStyle",
      params: {
        nodeId: node.id,
        target: "base",
        set: { transition: transitionOf(180, DEFAULT_CURVE) },
      },
    });
  }
  return ops;
}

/** Compares what is said, not the order it was said in. */
export function sameValues(a: unknown, b: unknown): boolean {
  const sorted = (_: string, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
      : v;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

/** The set whose looks the element has now, if any. */
export const currentSet = (node: RuneNode, sets: readonly StateSet[]): string | null =>
  sets.find((set) =>
    statesFor(node.type).every((s) => sameValues(node.style[s] ?? {}, set.styles[s] ?? {})),
  )?.id ?? null;
