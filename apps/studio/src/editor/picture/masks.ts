/** Shapes a picture can be cut to. They are stored as clip shapes, which every export knows. */
import type { StyleProps, VectorAsset, VectorNode } from "@rune/document";
import {
  combinedPath,
  maskPolygon,
  matrixOf,
  multiply,
  SHAPES,
  shapeSegments,
  shownChildren,
  transformSegments,
} from "@rune/graphics";

export type Clip = NonNullable<StyleProps["clipShape"]>;
export interface Mask {
  id: string;
  label: string;
  clip: Clip | null;
}

/** The outline of artwork as a clip shape, in percent of its frame. */
export function clipOf(asset: VectorAsset): Clip | null {
  const outlines: ReturnType<typeof shapeSegments>[] = [];
  const walk = (nodes: readonly VectorNode[], parent: ReturnType<typeof matrixOf>) => {
    for (const node of nodes) {
      if (node.hidden) continue;
      const m = multiply(parent, matrixOf(node.transform));
      if (node.type === "group" && !node.combine) walk(shownChildren(node, asset), m);
      else if (node.type === "group") {
        outlines.push(transformSegments(shapeSegments(combinedPath(node)), m));
      } else outlines.push(transformSegments(shapeSegments(node), m));
    }
  };
  walk(
    asset.rootIds.flatMap((id) => asset.nodes[id] ?? []),
    matrixOf(undefined),
  );
  const [x, y, width, height] = asset.viewBox;
  const points = maskPolygon(outlines, { x, y, width, height });
  return points && points.length >= 3 ? { type: "polygon", points } : null;
}

const fromShape = (id: string, label: string): Mask => {
  const shape = SHAPES.find((s) => s.id === id);
  return { id, label, clip: shape ? clipOf(shape.create(undefined, { fill: "#000000" })) : null };
};

let made: Mask[] | null = null;
export const masks = (): Mask[] => {
  if (made) return made;
  const all: Mask[] = [
    { id: "none", label: "None", clip: null },
    {
      id: "oval",
      label: "Oval",
      clip: { type: "ellipse", radiusX: 50, radiusY: 50, x: 50, y: 50 },
    },
    fromShape("arch", "Arch"),
    fromShape("polygon", "Hexagon"),
    fromShape("diamond", "Diamond"),
    fromShape("star", "Star"),
    fromShape("heart", "Heart"),
    fromShape("blob", "Blob"),
  ];
  made = all.filter((m) => m.id === "none" || m.clip);
  return made;
};

export const sameClip = (a: Clip | undefined, b: Clip | null): boolean =>
  JSON.stringify(a && a.type !== "none" ? a : null) === JSON.stringify(b);

/** The same shape as CSS, for previews. */
export function clipCss(clip: Clip | null | undefined): string | undefined {
  if (!clip || clip.type === "none") return undefined;
  if (clip.type === "polygon") {
    return `polygon(${clip.points.map(([x, y]) => `${x}% ${y}%`).join(",")})`;
  }
  if (clip.type === "circle") return `circle(${clip.radius}% at ${clip.x}% ${clip.y}%)`;
  if (clip.type === "ellipse") {
    return `ellipse(${clip.radiusX}% ${clip.radiusY}% at ${clip.x}% ${clip.y}%)`;
  }
  const round = clip.round ? ` round ${clip.round}px` : "";
  return `inset(${clip.top}% ${clip.right}% ${clip.bottom}% ${clip.left}%${round})`;
}
