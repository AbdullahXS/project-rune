/** Tools that put something new on the page by dragging. */
import { createId, type NodeType, type VectorAsset } from "@rune/document";
import {
  createShape,
  formatNumber,
  type Segment,
  serializePath,
  transformSegments,
  vectorToSvg,
} from "@rune/graphics";
import { curveAt, fitCurves } from "../geometry/freehand.ts";
import { type Point, type Rect, rectFromPoints } from "../geometry/rect.ts";
import { typedPair } from "../geometry/typed.ts";
import { DEFAULT_SIZE, type InsertKind, insertNode } from "../insert.ts";
import { viewRootId } from "../selection.ts";
import {
  containerAt,
  flowPlace,
  flows,
  type Gesture,
  type GestureEnv,
  type Modifiers,
  NO_LINES,
  slotAt,
  slotPlace,
} from "./gestures.ts";
import { isLiveKind, isStroke, type LiveShape, shapeAsset } from "./live-shape.ts";
import { cssPaint, lookOf, toolState } from "./tool-state.ts";

const VECTORS: readonly string[] = [
  "rectangle",
  "ellipse",
  "line",
  "arrow",
  "polygon",
  "star",
  "shape",
  "pencil",
];
export const nodeTypeOf = (kind: InsertKind): NodeType =>
  VECTORS.includes(kind) ? "vector" : (kind as NodeType);

/** A line is easier to pick up when its box is not a hair wide. */
const LINE_ROOM = 12;

/** The shape a tool draws into `rect`, from `a` to `b`. */
export function drawnShape(
  env: GestureEnv,
  kind: InsertKind,
  rect: Rect,
  a: Point,
  b: Point,
): { asset: VectorAsset; rect: Rect } | null {
  const { doc, shapeId } = env.store.getState();
  const look = lookOf(doc, kind);
  const s = toolState.getState();
  if (kind === "shape") {
    const asset = createShape(shapeId, undefined, { fill: look.fill, stroke: look.fill });
    return { asset, rect };
  }
  if (!isLiveKind(kind)) return null;
  const box = { ...rect };
  if (isStroke(kind)) {
    for (const [at, size] of [
      ["x", "w"],
      ["y", "h"],
    ] as const) {
      if (box[size] >= LINE_ROOM) continue;
      box[at] -= (LINE_ROOM - box[size]) / 2;
      box[size] = LINE_ROOM;
    }
  }
  box.w = Math.max(1, Math.round(box.w));
  box.h = Math.max(1, Math.round(box.h));
  const part = (p: Point) => ({ x: (p.x - box.x) / box.w, y: (p.y - box.y) / box.h });
  const shape: LiveShape =
    kind === "rectangle"
      ? { kind, radius: s.radius }
      : kind === "ellipse"
        ? { kind }
        : kind === "polygon"
          ? { kind, sides: s.sides }
          : kind === "star"
            ? { kind, points: s.points, inner: s.inner }
            : { kind, from: part(a), to: part(b) };
  return { asset: shapeAsset(shape, box.w, box.h, look), rect: box };
}

const markup = (env: GestureEnv, asset: VectorAsset) => {
  const { doc } = env.store.getState();
  return vectorToSvg(asset, { resolveColor: (token) => cssPaint(doc, { token }) });
};

/** Where something new goes: the container under the point, and its place in a flow. */
export function placeAt(env: GestureEnv, kind: InsertKind, point: Point) {
  const state = env.store.getState();
  const root = viewRootId(state);
  const containerId = containerAt(env, point, [nodeTypeOf(kind)]);
  if (kind === "section") {
    return { containerId: root, index: flowPlace(env, root, point).index };
  }
  const slot = slotAt(env, point, [nodeTypeOf(kind)]);
  if (slot) {
    const { index } = slotPlace(env, slot, point);
    return { containerId: slot.instanceId, index, fills: slot.slot };
  }
  // The page itself is not an element: new content goes into one of its sections.
  const inside = containerId === root && state.componentId === null ? null : containerId;
  return {
    containerId: inside,
    ...(inside && flows(env.store, inside) && { index: flowPlace(env, inside, point).index }),
  };
}

/**
 * Click for the default size, or drag. Alt draws from the centre, Shift keeps it square (lines: at
 * 45°), Space moves it, the arrow keys change sides, points and corners.
 */
export function drawGesture(
  env: GestureEnv,
  kind: InsertKind,
  origin: Point,
  onDone?: (id: string) => void,
): Gesture {
  let start = origin;
  let last = origin;
  let dragged = false;
  let shown: { rect: Rect; a: Point; b: Point } = {
    rect: { x: 0, y: 0, w: 0, h: 0 },
    a: origin,
    b: origin,
  };
  const line = kind === "line" || kind === "arrow";
  const measure = (p: Point, mods: Modifiers) => {
    if (mods.space) start = { x: start.x + p.x - last.x, y: start.y + p.y - last.y };
    last = p;
    let b = { ...p };
    if (mods.typed) {
      const sx = Math.sign(p.x - start.x) || 1;
      const sy = Math.sign(p.y - start.y) || 1;
      const [w, h] = typedPair(mods.typed, [Math.abs(p.x - start.x), Math.abs(p.y - start.y)]);
      if (line && !/[x×]/.test(mods.typed)) {
        const angle = Math.atan2(p.y - start.y, p.x - start.x);
        b = { x: start.x + (w ?? 0) * Math.cos(angle), y: start.y + (w ?? 0) * Math.sin(angle) };
      } else b = { x: start.x + (w ?? 0) * sx, y: start.y + (h ?? w ?? 0) * sy };
    } else if (mods.shiftKey) {
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      if (line) {
        const step = Math.PI / 4;
        const angle = Math.round(Math.atan2(dy, dx) / step) * step;
        const length = Math.hypot(dx, dy);
        b = { x: start.x + length * Math.cos(angle), y: start.y + length * Math.sin(angle) };
      } else {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        b = { x: start.x + side * Math.sign(dx || 1), y: start.y + side * Math.sign(dy || 1) };
      }
    }
    const a = mods.altKey ? { x: 2 * start.x - b.x, y: 2 * start.y - b.y } : start;
    shown = { rect: rectFromPoints(a, b), a, b };
    dragged ||= shown.rect.w > 4 || shown.rect.h > 4;
  };
  return {
    move(p, mods) {
      measure(p, mods);
      const { rect, a, b } = shown;
      const drawn = drawnShape(env, kind, rect, a, b);
      const s = toolState.getState();
      const extra =
        kind === "polygon" ? `  ·  ${s.sides}` : kind === "star" ? `  ·  ${s.points}` : "";
      const label = line
        ? `${Math.round(Math.hypot(b.x - a.x, b.y - a.y))}  ·  ${Math.round((Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI)}°`
        : `${Math.round(rect.w)} × ${Math.round(rect.h)}${extra}`;
      return {
        lines: NO_LINES,
        draft: rect,
        label: mods.typed || label,
        ...(drawn && { art: { svg: markup(env, drawn.asset), rect: drawn.rect } }),
      };
    },
    key(key) {
      const up = key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0;
      if (!up) return false;
      const s = toolState.getState();
      const step = (n: number, by: number, min: number, max: number) =>
        Math.min(max, Math.max(min, n + by));
      if (kind === "polygon") toolState.setState({ sides: step(s.sides, up, 3, 64) });
      else if (kind === "star") toolState.setState({ points: step(s.points, up, 3, 64) });
      else if (kind === "rectangle") toolState.setState({ radius: step(s.radius, up * 4, 0, 500) });
      else return false;
      return true;
    },
    end() {
      const { rect, a, b } = shown;
      const size = DEFAULT_SIZE[kind];
      const box = dragged ? rect : { x: origin.x, y: origin.y, w: size.w, h: size.h };
      const from = dragged ? a : { x: box.x, y: box.y + box.h / 2 };
      const to = dragged ? b : { x: box.x + box.w, y: box.y + box.h / 2 };
      const drawn = drawnShape(env, kind, box, from, to);
      const at = drawn?.rect ?? box;
      const id = insertNode(
        env.store,
        kind,
        {
          ...placeAt(env, kind, dragged ? { x: rect.x + 1, y: rect.y + 1 } : origin),
          at: { x: at.x, y: at.y },
          ...((dragged || drawn) && { size: { w: Math.max(1, at.w), h: Math.max(1, at.h) } }),
        },
        drawn ? { vector: drawn.asset } : {},
      );
      if (id) onDone?.(id);
    },
    cancel() {},
  };
}

/** A freehand line: follows the hand while drawing, then becomes a few smooth, editable curves. */
export function pencilGesture(env: GestureEnv, start: Point): Gesture {
  const points: Point[] = [start];
  const { doc } = env.store.getState();
  const look = lookOf(doc, "pencil");
  const color = cssPaint(doc, look.stroke) ?? "#888888";
  const closing = () => {
    const end = points.at(-1)!;
    return (
      points.length > 12 && Math.hypot(end.x - start.x, end.y - start.y) < env.snapDistance() * 1.5
    );
  };
  let d = `M${formatNumber(start.x)} ${formatNumber(start.y)}`;
  return {
    move(p) {
      points.push({ ...p });
      d += `L${formatNumber(p.x)} ${formatNumber(p.y)}`;
      return {
        lines: NO_LINES,
        path: { d: closing() ? `${d}Z` : d, width: look.strokeWidth, color },
      };
    },
    end() {
      const closed = closing();
      const input = closed ? [...points, start] : points;
      const curves = fitCurves(input, 0.4 + (toolState.getState().smoothing / 100) ** 2 * 24);
      if (curves.length === 0) return;
      const samples = curves.flatMap((c) =>
        Array.from({ length: 13 }, (_, i) => curveAt(c, i / 12)),
      );
      const xs = samples.map((p) => p.x);
      const ys = samples.map((p) => p.y);
      const x = Math.floor(Math.min(...xs));
      const y = Math.floor(Math.min(...ys));
      const w = Math.max(1, Math.ceil(Math.max(...xs)) - x);
      const h = Math.max(1, Math.ceil(Math.max(...ys)) - y);
      const segments: Segment[] = [
        { type: "M", ...curves[0]![0] },
        ...curves.map(
          ([, b, c, e]): Segment => ({ type: "C", x1: b.x, y1: b.y, x2: c.x, y2: c.y, ...e }),
        ),
        ...(closed ? [{ type: "Z" } as Segment] : []),
      ];
      const id = createId("v");
      const asset: VectorAsset = {
        id: createId("a"),
        kind: "vector",
        name: "Pencil line",
        viewBox: [0, 0, w, h],
        nodes: {
          [id]: {
            id,
            type: "path",
            d: serializePath(transformSegments(segments, [1, 0, 0, 1, -x, -y])),
            fill: "none",
            stroke: look.stroke,
            strokeWidth: look.strokeWidth,
            strokeLinecap: "round",
            strokeLinejoin: "round",
          },
        },
        rootIds: [id],
        origin: "drawn",
      };
      insertNode(
        env.store,
        "pencil",
        { ...placeAt(env, "pencil", start), at: { x, y }, size: { w, h } },
        { vector: asset },
      );
    },
    cancel() {},
  };
}
