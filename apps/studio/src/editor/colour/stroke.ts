/** An element's stroke, whether it is drawn inside, on or outside the edge. */
import type { StyleKey, StyleProps, StyleSet, StyleTarget } from "@rune/document";
import type { Viewport } from "../../store/editor-store.ts";
import type { StyleChange } from "../inspector/style-context.tsx";
import { inheritanceChain, resolveStyleValue } from "../inspector/style-target.ts";
import { alike } from "./alike.ts";
import type { Colour } from "./fills.ts";

export const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
export type Side = (typeof SIDES)[number];
export const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;
export type Corner = (typeof CORNERS)[number];
export type Place = "inside" | "centre" | "outside";
export type LineStyle = NonNullable<StyleProps["borderStyle"]>;

const PARTS = ["Width", "Style", "Color"] as const;
type Part = (typeof PARTS)[number];
export const sideKey = (side: Side | null, part: Part) => `border${side ?? ""}${part}` as StyleKey;
export const cornerKey = (corner: Corner | null) => `border${corner ?? ""}Radius` as StyleKey;

export const OUTLINE_KEYS = [
  "outlineWidth",
  "outlineStyle",
  "outlineColor",
  "outlineOffset",
] as const satisfies readonly StyleKey[];
const SIDE_KEYS = PARTS.flatMap((p) => SIDES.map((s) => sideKey(s, p)));
export const STROKE_KEYS: readonly StyleKey[] = [
  ...PARTS.map((p) => sideKey(null, p)),
  ...SIDE_KEYS,
  ...OUTLINE_KEYS,
];
export const CORNER_KEYS = CORNERS.map(cornerKey);

/** A value of one side or corner: its own, unless a nearer size sets them all at once. */
export function partOf(
  style: StyleSet,
  target: StyleTarget,
  viewport: Viewport,
  own: StyleKey,
  all: StyleKey,
): unknown {
  const a = resolveStyleValue(style, own, target, viewport);
  const b = resolveStyleValue(style, all, target, viewport);
  if (a.state === "unset") return b.value;
  if (b.state === "unset") return a.value;
  const chain = inheritanceChain(target, viewport);
  return chain.indexOf(a.source) <= chain.indexOf(b.source) ? a.value : b.value;
}

export interface Line {
  width: number;
  style: LineStyle;
  colour: Colour | undefined;
}
export interface Stroke {
  place: Place;
  /** Top, right, bottom, left; all the same for a centred or outer stroke. */
  sides: [Line, Line, Line, Line];
}

const line = (width: unknown, style: unknown, colour: unknown): Line => ({
  // As in CSS, a width without a style draws nothing.
  width: style === undefined || style === "none" ? 0 : ((width as number | undefined) ?? 3),
  style: (style as LineStyle | undefined) ?? "none",
  colour: colour as Colour | undefined,
});

export function readStroke(style: StyleSet, target: StyleTarget, viewport: Viewport): Stroke {
  const get = (key: StyleKey) => resolveStyleValue(style, key, target, viewport).value;
  const outer = line(get("outlineWidth") ?? 0, get("outlineStyle") ?? "solid", get("outlineColor"));
  if (outer.width > 0) {
    return {
      place: ((get("outlineOffset") as number | undefined) ?? 0) < 0 ? "centre" : "outside",
      sides: [outer, outer, outer, outer],
    };
  }
  const sides = SIDES.map((s) =>
    line(
      ...(PARTS.map((p) => partOf(style, target, viewport, sideKey(s, p), sideKey(null, p))) as [
        unknown,
        unknown,
        unknown,
      ]),
    ),
  );
  return { place: "inside", sides: sides as Stroke["sides"] };
}

export const hasStroke = (s: Stroke) => s.sides.some((l) => l.width > 0);

/** The value all chosen sides share, or undefined. */
export function shared<K extends keyof Line>(lines: readonly Line[], key: K): Line[K] | undefined {
  const [first, ...rest] = lines.map((l) => l[key]);
  return rest.every((v) => alike(v, first)) ? first : undefined;
}

/**
 * Changes the chosen side, or all of them. `base`: the size everything else takes over from, where
 * leaving a value out is enough to have none.
 */
export function editStroke(
  stroke: Stroke,
  side: Side | null,
  patch: Partial<Line> & { place?: Place },
  base: boolean,
): StyleChange {
  const { place = stroke.place, ...values } = patch;
  const visible = stroke.sides.find((l) => l.width > 0);
  const set: Record<string, unknown> = {};
  if (place !== "inside") {
    const was = stroke.sides[0];
    const next = { ...(visible ?? was), ...values };
    if (next.width > 0 && next.style === "none") next.style = "solid";
    set.outlineWidth = next.width;
    set.outlineStyle = next.style;
    if (next.colour !== undefined) set.outlineColor = next.colour;
    set.outlineOffset = place === "centre" ? -next.width / 2 : 0;
    const unset = STROKE_KEYS.filter((k) => !(k in set));
    if (!base) Object.assign(set, { borderWidth: 0 });
    return { set: set as StyleProps, unset: unset.filter((k) => !(k in set)) };
  }
  if (stroke.place !== "inside") {
    // Coming in from outside: everything is written as a border.
    const next = { ...(visible ?? stroke.sides[0]), ...values };
    Object.assign(set, { borderWidth: next.width, borderStyle: next.style });
    if (next.colour !== undefined) set.borderColor = next.colour;
    if (!base) set.outlineWidth = 0;
    return { set: set as StyleProps, unset: STROKE_KEYS.filter((k) => !(k in set)) };
  }
  const parts: [Part, unknown][] = [];
  if (values.width !== undefined) {
    parts.push(["Width", values.width]);
    const at = side ? [stroke.sides[SIDES.indexOf(side)]] : stroke.sides;
    if (values.width > 0 && values.style === undefined && at.some((l) => l?.style === "none")) {
      parts.push(["Style", visible?.style ?? "solid"]);
    }
  }
  if (values.style !== undefined) parts.push(["Style", values.style]);
  if (values.colour !== undefined) parts.push(["Color", values.colour]);
  for (const [part, value] of parts) set[sideKey(side, part)] = value;
  return {
    set: set as StyleProps,
    ...(!side && { unset: parts.flatMap(([p]) => SIDES.map((s) => sideKey(s, p))) }),
  };
}

export const noStroke = (base: boolean): StyleChange => ({
  ...(!base && { set: { borderWidth: 0, outlineWidth: 0 } as StyleProps }),
  unset: STROKE_KEYS.filter((k) => base || (k !== "borderWidth" && k !== "outlineWidth")),
});
