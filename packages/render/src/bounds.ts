import type { RuneDocument, Vec2 } from "@rune/document";
import { type FrameContent, type Matrix, maxScale, multiply } from "@rune/motion";
import { context2d, createCanvas } from "./canvas.ts";
import { type Box, grow, outlineBounds, shapeOutline, transformBox } from "./geometry.ts";
import { LETTER_SIZE, layoutText, type TextContent } from "./text.ts";
import { layoutAtoms, type PlacedAtom, placeAtoms } from "./units.ts";
import { wiggled } from "./wiggle.ts";

let measuring: ReturnType<typeof context2d> | undefined;
const measureContext = () => {
  measuring ??= context2d(createCanvas(1, 1));
  return measuring;
};

export const textLayout = (content: TextContent, family: string) =>
  layoutText(measureContext(), content, family);

/** Every movable piece of a text where its animators and path put it. */
export const textAtoms = (content: TextContent, family: string): PlacedAtom[] =>
  placeAtoms(content, layoutAtoms(measureContext(), content, family));

export function measureText(content: TextContent, family: string): Box {
  return textLayout(content, family).box;
}

/** The size a picture or drawing has at scale 1. */
export function assetSize(doc: RuneDocument, assetId: string): { width: number; height: number } {
  const asset = doc.assets[assetId];
  if (asset?.kind === "image" || asset?.kind === "video") return asset.storage;
  if (asset?.kind === "vector") return { width: asset.viewBox[2], height: asset.viewBox[3] };
  return { width: 0, height: 0 };
}

export const centred = ({ width, height }: { width: number; height: number }): Box => ({
  x: -width / 2,
  y: -height / 2,
  width,
  height,
});

const empty = (): Box => ({ x: 0, y: 0, width: 0, height: 0 });

export function union(boxes: Box[]): Box {
  if (!boxes.length) return empty();
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

type ShapeContent = Extract<FrameContent, { type: "shape" }>;
type Placed = { box: Box; matrix: Matrix };

/** The boxes of the things a text or shape is made of, when they can move apart. */
function pieces(content: FrameContent, family: string): Placed[] | null {
  if (content.type === "text" && (content.animators.length || content.path)) {
    const stroke = content.paint.stroke ? content.paint.strokeWidth : 0;
    return textAtoms(content, family)
      .filter((a) => a.opacity > 0)
      .map((a) => ({
        // Blur and outline are in layer pixels; the box is in the letter's own.
        box: grow(
          a.atom.ink,
          ((a.blur * 1.5 + stroke) * LETTER_SIZE) / content.size / Math.max(maxScale(a.home), 1e-3),
        ),
        matrix: a.matrix,
      }));
  }
  if (content.type === "shape" && content.copies) {
    const box = shapeBox(content);
    return content.copies.map((c) => ({ box, matrix: c.matrix }));
  }
  return null;
}

/** One copy of a shape with its bends and outline. */
function shapeBox(content: ShapeContent): Box {
  const outline = shapeOutline(content);
  const box = outlineBounds([content.wiggle ? wiggled(outline, content.wiggle) : outline]);
  return content.paint.stroke && content.paint.strokeWidth > 0
    ? grow(box, content.paint.strokeWidth / 2)
    : box;
}

/** Corners of every moving piece, so motion blur notices pieces that move inside a still box. */
export function piecePoints(content: FrameContent, family: string): Vec2[] {
  return (pieces(content, family) ?? []).slice(0, 200).flatMap(({ box, matrix }) => {
    const m = multiply(matrix, [1, 0, 0, 1, box.x, box.y]);
    return [
      [m[4], m[5]] as Vec2,
      [m[4] + m[0] * box.width + m[2] * box.height, m[5] + m[1] * box.width + m[3] * box.height],
    ] as Vec2[];
  });
}

/** A layer's box in its own pixels, for selection and handles. */
export function contentBounds(content: FrameContent, doc: RuneDocument, family?: string): Box {
  const face = family ?? "sans-serif";
  const moving = pieces(content, face);
  if (moving) return union(moving.map(({ box, matrix }) => transformBox(matrix, box)));
  switch (content.type) {
    case "shape":
      return shapeBox(content);
    case "text":
      return measureText(content, face);
    case "image":
    case "vector":
    case "video":
      return centred(assetSize(doc, content.assetId));
    case "comp":
      return centred(content.frame);
    case "scene":
      return centred(content.scene);
    case "fluid":
      return centred(content.field);
    case "particles":
    case "transition":
    case "adjustment":
      return empty();
  }
}
