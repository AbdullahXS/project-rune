import {
  type BezierPath,
  type Composition,
  createId,
  createTextAnimator,
  type IdFactory,
  type LayerOf,
  type Operation,
  type TextAnimator,
} from "@rune/document";
import { setOp } from "./edits.ts";
import { ellipsePath, roundVec } from "./geometry.ts";
import type { AnimatorProp } from "./properties.ts";

/** Text animators, text on a path and shape operators as operations. */

/** A change that shows at once: what a newly added property starts with. */
export function animatorStart(key: AnimatorProp, size: number) {
  switch (key) {
    case "position":
      return { v: [0, Math.round(size * 0.5)] };
    case "scale":
      return { v: [0.5, 0.5] };
    case "rotation":
      return { v: 45 };
    case "opacity":
      return { v: 0 };
    case "blur":
      return { v: Math.round(size * 0.15) };
    case "tracking":
      return { v: 0.2 };
    case "fill":
      return { v: "#409cff" };
  }
}

const animatorsOf = (layer: LayerOf<"text">) => layer.props.animators ?? [];

const writeAnimators = (comp: Composition, layer: LayerOf<"text">, list: TextAnimator[]) => [
  setOp(comp, layer.id, "props.animators", list.length ? list : undefined),
];

export function nextAnimatorName(layer: LayerOf<"text">): string {
  const taken = new Set(animatorsOf(layer).map((a) => a.name));
  let n = 1;
  while (taken.has(`Animator ${n}`)) n++;
  return `Animator ${n}`;
}

export function addAnimator(
  comp: Composition,
  layer: LayerOf<"text">,
  key: AnimatorProp,
  size: number,
  ids: IdFactory = createId,
): { ops: Operation[]; id: string } {
  const animator = createTextAnimator(
    { name: nextAnimatorName(layer), [key]: animatorStart(key, size) },
    ids,
  );
  return { ops: writeAnimators(comp, layer, [...animatorsOf(layer), animator]), id: animator.id };
}

export function duplicateAnimator(
  comp: Composition,
  layer: LayerOf<"text">,
  id: string,
  ids: IdFactory = createId,
): Operation[] {
  const list = [...animatorsOf(layer)];
  const index = list.findIndex((a) => a.id === id);
  const source = list[index];
  if (!source || list.length >= 32) return [];
  const taken = new Set(list.map((a) => a.name));
  const base = source.name.replace(/ \d+$/, "");
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  list.splice(index + 1, 0, {
    ...structuredClone(source),
    id: ids("x"),
    name: `${base} ${n}`.slice(0, 120),
  });
  return writeAnimators(comp, layer, list);
}

export function moveAnimator(
  comp: Composition,
  layer: LayerOf<"text">,
  id: string,
  by: 1 | -1,
): Operation[] {
  const list = [...animatorsOf(layer)];
  const index = list.findIndex((a) => a.id === id);
  const to = index + by;
  if (index < 0 || to < 0 || to >= list.length) return [];
  const [one] = list.splice(index, 1);
  list.splice(to, 0, one as TextAnimator);
  return writeAnimators(comp, layer, list);
}

export const removeAnimator = (comp: Composition, layer: LayerOf<"text">, id: string) =>
  writeAnimators(
    comp,
    layer,
    animatorsOf(layer).filter((a) => a.id !== id),
  );

// ── text on a path ────────────────────────────────────────────────────────────

export type PathShape = "circle" | "wave" | "line";

/**
 * A starting path around the layer's origin, sized to the text. `width` is the width of the line
 * as set now.
 */
export function textPath(
  shape: PathShape,
  width: number,
  size: number,
  comp: Pick<Composition, "width" | "height">,
): BezierPath {
  const short = Math.min(comp.width, comp.height);
  if (shape === "circle") {
    const r = Math.round(Math.min(short * 0.42, Math.max(size * 1.2, width / (2 * Math.PI * 0.7))));
    // Starts at the bottom and runs clockwise, so centred text reads across the top.
    const { points } = ellipsePath({ x: -r, y: -r, width: r * 2, height: r * 2 });
    const rounded = points.map((q) => ({
      p: roundVec(q.p),
      ...(q.i && { i: roundVec(q.i) }),
      ...(q.o && { o: roundVec(q.o) }),
    }));
    return { closed: true, points: [...rounded.slice(2), ...rounded.slice(0, 2)] };
  }
  const half = Math.round(Math.min(comp.width * 0.45, Math.max(width * 0.6, comp.width * 0.3)));
  if (shape === "line") return { closed: false, points: [{ p: [-half, 0] }, { p: [half, 0] }] };
  const rise = Math.round(size * 0.8);
  const pull = Math.round(half / 3);
  const at = (x: number, y: number) => ({
    p: [x, y] as [number, number],
    i: [-pull, 0] as [number, number],
    o: [pull, 0] as [number, number],
  });
  return {
    closed: false,
    points: [
      at(-half, 0),
      at(-Math.round(half / 2), -rise),
      at(0, 0),
      at(Math.round(half / 2), rise),
      at(half, 0),
    ],
  };
}

export const setTextPath = (comp: Composition, layerId: string, path: BezierPath): Operation[] => [
  setOp(comp, layerId, "props.path", { v: path }),
  setOp(comp, layerId, "props.pathOffset", { v: 0 }),
];

export const removeTextPath = (comp: Composition, layerId: string): Operation[] => [
  setOp(comp, layerId, "props.path", undefined),
  setOp(comp, layerId, "props.pathOffset", undefined),
];

// ── shape operators ───────────────────────────────────────────────────────────

export type ShapeOperator = "trim" | "dash" | "wiggle" | "repeat";

export function operatorDefault(kind: ShapeOperator, layer: LayerOf<"shape">, seed = 1) {
  const [w, h] = layer.props.size.v;
  const size = Math.max(1, Math.min(w, h));
  const stroke = Math.max(1, layer.props.strokeWidth.v || 8);
  switch (kind) {
    case "trim":
      return { start: { v: 0 }, end: { v: 1 }, offset: { v: 0 } };
    case "dash":
      return {
        length: { v: Math.round(stroke * 3) },
        gap: { v: Math.round(stroke * 2) },
        offset: { v: 0 },
      };
    case "wiggle":
      return {
        size: { v: Math.max(2, Math.round(size * 0.04)) },
        detail: { v: 8 },
        evolution: { v: 0 },
        seed,
      };
    case "repeat":
      return {
        copies: { v: 3 },
        offset: { v: 0 },
        position: { v: [Math.round(w * 1.2), 0] },
        scale: { v: [1, 1] },
        rotation: { v: 0 },
        fade: { v: 1 },
      };
  }
}

/** Switches an operator on or off. Dashes need an outline to lie on, so one comes with them. */
export function toggleOperator(
  comp: Composition,
  layer: LayerOf<"shape">,
  kind: ShapeOperator,
  on: boolean,
  seed = 1,
): Operation[] {
  if (!on) return [setOp(comp, layer.id, `props.${kind}`, undefined)];
  const outline =
    kind === "dash" && (layer.props.stroke === null || layer.props.strokeWidth.v <= 0)
      ? [
          ...(layer.props.stroke === null
            ? [setOp(comp, layer.id, "props.stroke", { v: "#ffffff" })]
            : []),
          ...(layer.props.strokeWidth.v <= 0
            ? [setOp(comp, layer.id, "props.strokeWidth", { v: 8 })]
            : []),
        ]
      : [];
  return [...outline, setOp(comp, layer.id, `props.${kind}`, operatorDefault(kind, layer, seed))];
}

export const newSeed = (old = 0) => (old * 48271 + 12345) % 100000;
