/** What the shape tools draw, built on the adjustable shapes of `@rune/graphics`. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import { fitAsset, liveOf, newLive, vectorToSvg, withLive } from "@rune/graphics";
import type { Point } from "../geometry/rect.ts";

export type LiveShape =
  | { kind: "rectangle"; radius: number }
  | { kind: "ellipse" }
  | { kind: "polygon"; sides: number }
  /** `inner` is the inner radius in percent. */
  | { kind: "star"; points: number; inner: number }
  /** End points as fractions of the box. */
  | { kind: "line"; from: Point; to: Point }
  | { kind: "arrow"; from: Point; to: Point };
export type LiveKind = LiveShape["kind"];

export type Paint = NonNullable<VectorNode["fill"]>;
export interface ShapeLook {
  fill: Paint;
  stroke: Paint;
  strokeWidth: number;
}

const NAMES: Record<LiveKind, string> = {
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  polygon: "Polygon",
  star: "Star",
  line: "Line",
  arrow: "Arrow",
};
export const isLiveKind = (kind: string): kind is LiveKind => kind in NAMES;
export const isStroke = (kind: string) => kind === "line" || kind === "arrow";

type Leaf = Exclude<VectorNode, { type: "group" }>;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The only thing drawn in an asset, when there is just one. */
export function onlyNode(asset: VectorAsset): Leaf | null {
  const node = asset.rootIds.length === 1 ? asset.nodes[asset.rootIds[0]!] : undefined;
  return node && !node.transform && node.type !== "group" ? node : null;
}

function withNumbers(node: Leaf, shape: LiveShape): VectorNode {
  const live = liveOf(node);
  if (!live) return node;
  if (shape.kind === "rectangle" && live.kind === "rect") {
    const r = shape.radius;
    return withLive(node, { ...live, corners: [r, r, r, r] });
  }
  if (shape.kind === "polygon" && live.kind === "polygon") {
    return withLive(node, { ...live, sides: shape.sides });
  }
  if (shape.kind === "star" && live.kind === "star") {
    return withLive(node, { ...live, points: shape.points, depth: 1 - shape.inner / 100 });
  }
  return node;
}

export function shapeAsset(shape: LiveShape, w: number, h: number, look: ShapeLook): VectorAsset {
  const id = createId("v");
  const box = { x: 0, y: 0, width: w, height: h };
  let node: VectorNode;
  if (shape.kind === "line" || shape.kind === "arrow") {
    node = {
      id,
      type: "line",
      x1: round(shape.from.x * w),
      y1: round(shape.from.y * h),
      x2: round(shape.to.x * w),
      y2: round(shape.to.y * h),
      fill: "none",
      stroke: look.stroke,
      strokeWidth: Math.max(0.5, look.strokeWidth),
      ...(shape.kind === "arrow" && { strokeEnd: "arrow" as const }),
    };
  } else {
    const plain: Leaf = {
      id,
      type: "rect",
      ...box,
      fill: look.fill,
      ...(look.strokeWidth > 0 &&
        look.stroke !== "none" && { stroke: look.stroke, strokeWidth: look.strokeWidth }),
    };
    const kind = shape.kind === "rectangle" ? "rect" : shape.kind;
    node = withNumbers(withLive(plain, newLive(kind, box)) as Leaf, shape);
  }
  return {
    id: createId("a"),
    kind: "vector",
    name: NAMES[shape.kind],
    viewBox: [0, 0, w, h],
    nodes: { [id]: node },
    rootIds: [id],
    origin: "drawn",
  };
}

/** What a drawing is, or null when it is artwork of its own. */
export function readShape(asset: VectorAsset): LiveShape | null {
  const node = onlyNode(asset);
  const [x, y, w, h] = asset.viewBox;
  if (!node || w <= 0 || h <= 0) return null;
  if (node.type === "line") {
    return {
      kind: node.strokeEnd && node.strokeEnd !== "none" ? "arrow" : "line",
      from: { x: (node.x1 - x) / w, y: (node.y1 - y) / h },
      to: { x: (node.x2 - x) / w, y: (node.y2 - y) / h },
    };
  }
  const live = liveOf(node);
  switch (live?.kind) {
    case "rect":
      return { kind: "rectangle", radius: live.corners[0] };
    case "ellipse":
      return { kind: "ellipse" };
    case "polygon":
      return { kind: "polygon", sides: live.sides };
    case "star":
      return { kind: "star", points: live.points, inner: Math.round((1 - live.depth) * 100) };
    default:
      return null;
  }
}

/** The same drawing with other numbers. */
export function reshape(asset: VectorAsset, shape: LiveShape): VectorAsset {
  const node = onlyNode(asset);
  return node ? { ...asset, nodes: { [node.id]: withNumbers(node, shape) } } : asset;
}

/** Drawn artwork redrawn for a new box: corners, strokes and arrow heads keep their size. */
export function refit(asset: VectorAsset, w: number, h: number): VectorAsset | null {
  if (asset.origin !== "drawn" || w <= 0 || h <= 0) return null;
  const next = fitAsset(asset, w, h);
  return next === asset ? null : next;
}

/** Shows other artwork in an element while a handle is dragged. Returns the undo. */
export function previewAsset(el: Element, asset: VectorAsset): () => void {
  const svg = el.querySelector("svg");
  if (!svg) return () => {};
  // Markup from our own serialiser, never from a file.
  const template = el.ownerDocument.createElement("template");
  template.innerHTML = vectorToSvg(asset, { idPrefix: "preview-" });
  const twin = template.content.firstElementChild as SVGElement | null;
  if (!twin) return () => {};
  twin.setAttribute("width", "100%");
  twin.setAttribute("height", "100%");
  twin.setAttribute("overflow", "visible");
  twin.style.display = "block";
  const display = svg.style.display;
  svg.style.display = "none";
  svg.after(twin);
  return () => {
    twin.remove();
    svg.style.display = display;
  };
}
