/**
 * Layers whose pixels are made from something else: words, or a whole picture with layers of its
 * own. The pixels are what is drawn; the source is kept beside them, so that the words can be
 * changed and a picture made smaller and larger again without losing anything.
 *
 * `drawn` names the pixels it was made into. Whatever paints on the layer makes others, and with
 * that the source no longer holds, without any tool having to know of it.
 */
import { z } from "zod";
import { LayerReader, renderCpu } from "./compose.ts";
import type { Space } from "./icc.ts";
import { type Matrix, moved, onMatrix, STAYS } from "./matrix.ts";
import type { Layer, Picture, PixelLayer } from "./model.ts";

export { after, type Matrix, moved, onMatrix, STAYS } from "./matrix.ts";

import {
  blank,
  contentBounds,
  fromPixels,
  isEmpty,
  type Rect,
  type Surface,
  shift,
} from "./surface.ts";
import { bake, cornersOf, type Placing, type Point } from "./transform.ts";

/** The matrix that takes a rectangle to four corners, if a matrix can. */
export function matrixOf(from: Rect, points: readonly Point[]): Matrix | null {
  const [p, q, r, s] = points as readonly [Point, Point, Point, Point];
  const off = Math.hypot(p.x - q.x + r.x - s.x, p.y - q.y + r.y - s.y);
  if (!(off < 0.05) || from.width <= 0 || from.height <= 0) return null;
  const [a, b] = [(q.x - p.x) / from.width, (q.y - p.y) / from.width];
  const [c, d] = [(s.x - p.x) / from.height, (s.y - p.y) / from.height];
  if (Math.abs(a * d - b * c) < 1e-9) return null;
  return [a, b, c, d, p.x - a * from.x - c * from.y, p.y - b * from.x - d * from.y];
}
export const matrixOfPlacing = (p: Placing): Matrix | null =>
  p.kind === "corners" ? matrixOf(p.from, p.points) : null;

export const TextSpecSchema = z.strictObject({
  text: z.string().max(10_000),
  family: z.string().min(1).max(200),
  weight: z.number().int().min(100).max(900),
  italic: z.boolean(),
  size: z.number().min(1).max(4000),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  align: z.enum(["left", "centre", "right"]),
  /** Height of a line, as a multiple of the size. */
  leading: z.number().min(0.5).max(5),
  /** Between letters, in thousandths of the size. */
  spacing: z.number().min(-500).max(2000),
  /** Lines break at this width; null: only where the text says so. */
  width: z.number().min(1).max(100_000).nullable(),
});
export type TextSpec = z.infer<typeof TextSpecSchema>;

export type LayerSource = {
  matrix: Matrix;
  drawn: Surface;
} & (
  | {
      kind: "text";
      text: TextSpec;
      /** The pixels were stretched; the words are to be drawn anew. */
      rough?: boolean;
    }
  | { kind: "picture"; picture: Picture; active: string }
);

/** What the layer is made from, as long as nobody painted on it. */
export const sourceOf = (l: Layer | undefined): LayerSource | null =>
  l?.kind === "pixels" && l.source && l.source.drawn === l.surface ? l.source : null;

const plain = (p: Picture): PixelLayer | null => {
  const l = p.root.length === 1 ? p.layers[p.root[0] as string] : undefined;
  const alone =
    l?.kind === "pixels" &&
    l.visible &&
    l.opacity === 1 &&
    l.blend === "normal" &&
    !l.mask &&
    !l.x &&
    !l.y &&
    !l.filters.some((f) => f.on);
  if (!alone) return null;
  const box = contentBounds(l.surface);
  const inside =
    box.x >= 0 && box.y >= 0 && box.x + box.width <= p.width && box.y + box.height <= p.height;
  return inside ? l : null;
};
const flat = new WeakMap<Picture, Surface>();
/** All layers of a picture in one, cut to its size. */
export function flattened(p: Picture, space: Space): Surface {
  const held = flat.get(p);
  if (held) return held;
  let made = plain(p)?.surface;
  if (!made) {
    const reader = new LayerReader(() => p, space);
    const tiles = new Map(blank(4).tiles);
    for (let y = 0; y < p.height; y += 1024) {
      for (let x = 0; x < p.width; x += 1024) {
        const rect = {
          x,
          y,
          width: Math.min(1024, p.width - x),
          height: Math.min(1024, p.height - y),
        };
        for (const [key, tile] of fromPixels(renderCpu(p, reader, rect, 0), rect, 4).tiles)
          tiles.set(key, tile);
      }
    }
    made = { channels: 4, fill: 0, tiles };
  }
  flat.set(p, made);
  return made;
}

/** The pixels of a picture put through a matrix, and where they lie. */
export function drawNested(
  inner: Picture,
  matrix: Matrix,
  space: Space,
): { surface: Surface; x: number; y: number; matrix: Matrix } {
  const surface = flattened(inner, space);
  const [a, b, c, d, e, f] = matrix;
  const near = (v: number, to: number) => Math.abs(v - to) < 1e-6;
  if (near(a, 1) && near(b, 0) && near(c, 0) && near(d, 1)) {
    if (near(e, Math.round(e)) && near(f, Math.round(f)))
      return { surface, x: Math.round(e), y: Math.round(f), matrix: STAYS };
  }
  const from = { x: 0, y: 0, width: inner.width, height: inner.height };
  const box = contentBounds(surface);
  if (isEmpty(box)) return { surface, x: 0, y: 0, matrix };
  const points = cornersOf(from).map((p) => onMatrix(matrix, p)) as [Point, Point, Point, Point];
  const reader = new LayerReader(() => inner, space);
  const made = bake(
    (level, area) => reader.mips.read("nested", surface, 0, 0, level, area),
    surface,
    { kind: "corners", from, points },
  );
  return { surface: made, x: 0, y: 0, matrix };
}

/** A layer that shows a picture with layers of its own. */
export const nestedIn = (
  l: PixelLayer,
  inner: Picture,
  active: string,
  /** From the inner picture to the outer one. */
  matrix: Matrix,
  space: Space,
): PixelLayer => {
  const { surface, x, y, matrix: own } = drawNested(inner, matrix, space);
  return {
    ...l,
    surface,
    x,
    y,
    source: { kind: "picture", picture: inner, active, matrix: own, drawn: surface },
  };
};
/** From the source to the picture the layer is in. */
export const wholeMatrix = (l: PixelLayer, s: LayerSource): Matrix => moved(s.matrix, l.x, l.y);

/** What of a picture is filled, all layers together, cut to its size. */
export function filled(p: Picture, ids: readonly string[]): Rect | null {
  let out: Rect | null = null;
  for (const id of ids) {
    const l = p.layers[id];
    if (l?.kind !== "pixels") continue;
    const box = shift(contentBounds(l.surface), l.x, l.y);
    if (isEmpty(box)) continue;
    if (!out) out = box;
    else {
      const x = Math.min(out.x, box.x);
      const y = Math.min(out.y, box.y);
      out = {
        x,
        y,
        width: Math.max(out.x + out.width, box.x + box.width) - x,
        height: Math.max(out.y + out.height, box.y + box.height) - y,
      };
    }
  }
  return out;
}
