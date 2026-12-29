import type { RuneDocument } from "@rune/document";
import {
  type FrameContent,
  type FrameLayer,
  type FramePaint,
  invert,
  type Matrix,
  maxScale,
  mixColor,
  multiply,
  type Rgba,
} from "@rune/motion";
import { CanvasTexture, LinearFilter, type Texture } from "three";
import { assetSize, centred, textAtoms, textLayout, union } from "../bounds.ts";
import { type Canvas2D, context2d, createCanvas } from "../canvas.ts";
import type { Footage } from "../footage/footage.ts";
import {
  type Box,
  grow,
  intersect,
  outlineBounds,
  type Subpath,
  shapeOutline,
  transformBox,
  trimSubpath,
} from "../geometry.ts";
import type { Gpu } from "../gpu/gpu.ts";
import { applyFont, LETTER_SIZE, type TextContent } from "../text.ts";
import { type PlacedAtom, separable } from "../units.ts";
import { wiggled } from "../wiggle.ts";
import type { AssetStore } from "./assets.ts";

export type Paint =
  | { type: "own" }
  | { type: "tint"; color: Rgba }
  | { type: "gradient"; gradient: NonNullable<FramePaint["gradient"]>; box: Box };

/** A texture covering `rect` in layer pixels, and how to colour its coverage. */
export interface Part {
  texture: Texture;
  rect: Box;
  paint: Paint;
  /** Moves the part before the layer's own transform: letters and copies. */
  matrix?: Matrix;
  opacity?: number;
  /** Softness in layer pixels. */
  blur?: number;
  /** Parts of one group are put together first and then shown at `alpha`. */
  group?: number;
  alpha?: number;
}

interface Entry {
  texture: Texture;
  rect: Box;
  bytes: number;
  used: number;
  /** The request that last asked for it; its textures are about to be drawn. */
  call: number;
}

export interface Placement {
  /** Layer pixels to target pixels. */
  matrix: Matrix;
  width: number;
  height: number;
  /** Several copies use the drawing, so more of it than one of them shows is worth having. */
  shared?: boolean;
}

/** Transparent texels around each source, so bilinear edges stay smooth. */
const PAD = 2;
/** Sizes step in quarter octaves, never below the size on screen. */
export const stepScale = (s: number) => 2 ** (Math.ceil(Math.log2(s) * 4 - 1e-6) / 4);

/**
 * One drawing serves every copy down to half its size: shrinking by less than two loses nothing,
 * and an outline that never stops changing is drawn once or twice a moment, not once per copy.
 */
export function sharedScales(scales: readonly number[]): number[] {
  const sizes = [...new Set(scales)].filter((s) => s > 0 && Number.isFinite(s));
  sizes.sort((a, b) => b - a);
  const drawn = new Map<number, number>();
  let base = Number.POSITIVE_INFINITY;
  for (const s of sizes) {
    if (!Number.isFinite(base) || s < base / 2 - 1e-9) base = s;
    drawn.set(s, base);
  }
  return scales.map((s) => drawn.get(s) ?? 0);
}

const rgba = ([r, g, b, a]: Rgba) => `rgba(${r * 255},${g * 255},${b * 255},${a})`;
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;
type Draw = (ctx: Canvas2D) => void;

export class Sources {
  private readonly cache = new Map<string, Entry>();
  bytes = 0;
  private frame = 0;
  private call = 0;
  /** A quarter of the largest picture the chip can hold, in bytes: 256 MB at 16 384. */
  private readonly budget: number;

  private readonly gpu: Gpu;
  readonly assets: AssetStore;
  private readonly footage: Footage;

  constructor(gpu: Gpu, assets: AssetStore, footage: Footage) {
    this.gpu = gpu;
    this.assets = assets;
    this.footage = footage;
    this.budget = gpu.limits.maxSize ** 2;
  }

  /** Which decoded frames a picture of these layers shows. */
  arrived(layers: readonly FrameLayer[]): string {
    return this.footage.arrived(layers);
  }

  /** Draw the parts before asking for others: the cache may drop them then. */
  parts(doc: RuneDocument, content: FrameContent, at: Placement): Part[] {
    this.call++;
    const [a, b, c, d] = at.matrix;
    let sx = Math.hypot(a, b);
    let sy = Math.hypot(c, d);
    if (!(sx > 1e-5 && sy > 1e-5) || !invert(at.matrix)) return [];
    // A sheared layer needs the same sharpness along both of its own axes.
    if (Math.abs(a * c + b * d) / (sx * sy) > 0.05) sx = sy = Math.max(sx, sy) * Math.SQRT2;
    const scale = [stepScale(sx), stepScale(sy)] as const;
    switch (content.type) {
      case "shape":
        return this.shape(content, at, scale);
      case "text":
        return this.text(doc, content, at, scale);
      // Frames change too often for the cache; footage keeps its own textures.
      case "video":
        return this.footage.parts(doc, content, at, scale);
      case "image": {
        const picture = this.assets.picture(doc, content.assetId);
        if (!picture) return [];
        const box = centred(assetSize(doc, content.assetId));
        // A bitmap holds no more detail than its own pixels.
        const s = [Math.min(1, scale[0]), Math.min(1, scale[1])] as const;
        return this.raster(`i:${picture.key}`, box, at, s, { type: "own" }, (ctx) => {
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(picture.image, box.x, box.y, box.width, box.height);
        });
      }
      case "vector": {
        const drawing = this.assets.drawing(doc, content.assetId);
        if (!drawing) return [];
        const box = centred(assetSize(doc, content.assetId));
        return this.raster(`v:${drawing.key}`, box, at, scale, { type: "own" }, (ctx) => {
          ctx.drawImage(drawing.image, box.x, box.y, box.width, box.height);
        });
      }
      default:
        return [];
    }
  }

  /** Coverage of a filled outline with the edge grown (or shrunk) by `expansion`: a mask. */
  outline(key: string, paths: Subpath[], expansion: number, at: Placement): Part[] {
    this.call++;
    const [a, b, c, d] = at.matrix;
    const s = Math.max(Math.hypot(a, b), Math.hypot(c, d));
    if (!(s > 1e-5) || !invert(at.matrix)) return [];
    const scale = stepScale(s);
    const box = grow(outlineBounds(paths), Math.max(0, expansion));
    const id = `m:${key}:${expansion}`;
    return this.raster(id, box, at, [scale, scale], { type: "own" }, (ctx) => {
      const path = path2d(paths);
      ctx.fillStyle = "#fff";
      ctx.fill(path);
      if (expansion === 0) return;
      if (expansion < 0) ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "#fff";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.abs(expansion) * 2;
      ctx.stroke(path);
    });
  }

  private shape(
    content: Extract<FrameContent, { type: "shape" }>,
    at: Placement,
    scale: readonly [number, number],
  ): Part[] {
    const base = shapeOutline(content);
    const outline = content.wiggle ? wiggled(base, content.wiggle) : base;
    const paths = content.trim ? trimSubpath(outline, content.trim) : [outline];
    if (!paths.some((p) => p.segments.length)) return [];
    const geometry = JSON.stringify(paths);
    const bounds = outlineBounds(paths);
    const whole = outlineBounds([outline]);
    const one = (place: Placement, s: readonly [number, number]) =>
      this.outlined(content, paths, geometry, bounds, whole, place, s);
    if (!content.copies) return one(at, scale);
    const scales = sharedScales(
      content.copies.map((copy) =>
        copy.opacity > 0 ? stepScale(maxScale(multiply(at.matrix, copy.matrix))) : 0,
      ),
    );
    return content.copies.flatMap((copy, i) => {
      const matrix = multiply(at.matrix, copy.matrix);
      const s = scales[i] as number;
      if (!(s > 1e-4) || !invert(matrix)) return [];
      return one({ ...at, matrix, shared: true }, [s, s]).map((part) => ({
        ...part,
        matrix: copy.matrix,
        group: i,
        alpha: copy.opacity,
      }));
    });
  }

  /** Fill and outline of one shape. */
  private outlined(
    content: Extract<FrameContent, { type: "shape" }>,
    paths: Subpath[],
    geometry: string,
    bounds: Box,
    whole: Box,
    at: Placement,
    scale: readonly [number, number],
  ): Part[] {
    const { paint, dash } = content;
    const parts: Part[] = [];
    const fill = fillPaint(paint, whole);
    if (fill && bounds.width > 0 && bounds.height > 0) {
      parts.push(
        ...this.raster(`f:${geometry}`, bounds, at, scale, fill, (ctx) => {
          ctx.fillStyle = "#fff";
          ctx.fill(path2d(paths));
        }),
      );
    }
    const width = paint.strokeWidth;
    if (paint.stroke && paint.stroke[3] > 0 && width > 0) {
      const reach = (width / 2) * (paint.strokeJoin === "miter" ? 10 : 1.5);
      const dashes = dash && dash.length + dash.gap > 0 ? dash : undefined;
      const style = `${width}:${paint.strokeCap}:${paint.strokeJoin}`;
      const key = `s:${style}:${dashes ? Object.values(dashes).join() : ""}:${geometry}`;
      const tint: Paint = { type: "tint", color: paint.stroke };
      parts.push(
        ...this.raster(key, grow(bounds, Math.min(reach, width * 3)), at, scale, tint, (ctx) => {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = width;
          ctx.lineCap = paint.strokeCap;
          ctx.lineJoin = paint.strokeJoin;
          if (dashes) {
            ctx.setLineDash([dashes.length, dashes.gap]);
            // A growing offset moves the dashes forward along the outline.
            ctx.lineDashOffset = -dashes.offset;
          }
          ctx.stroke(path2d(paths));
        }),
      );
    }
    return parts;
  }

  private text(
    doc: RuneDocument,
    content: TextContent,
    at: Placement,
    scale: readonly [number, number],
  ): Part[] {
    const face = this.assets.face(doc, content.font, content.weight, content.italic);
    if (!face || !content.text) return [];
    const { family } = face;
    const { text, weight, italic, size, tracking, leading, align, width, paint } = content;
    // Animated spacing or size only moves letters, where drawing lines anew would cost a
    // texture per moment.
    const elastic = content.elastic && text.split(/\s+/).every(separable);
    if (content.animators.length || content.path || elastic) {
      return this.atoms(content, family, at);
    }
    const id = JSON.stringify([
      text,
      family,
      weight,
      italic,
      size,
      tracking,
      leading,
      align,
      width,
      content.fromBottom,
    ]);
    const layout = textLayout(content, family);
    const stroked = paint.stroke && paint.stroke[3] > 0 && paint.strokeWidth > 0;
    const fill = fillPaint(paint, layout.box);
    const margin = size * 0.1 + (stroked ? paint.strokeWidth * 2 : 0);
    const ink = grow(layout.ink, margin);
    const each = (ctx: Canvas2D, run: (line: string, x: number, y: number) => void) => {
      applyFont(ctx, content, family);
      for (const l of layout.lines) {
        ctx.direction = l.rtl ? "rtl" : "ltr";
        run(l.text, l.x, l.y);
      }
    };
    // Colour emoji would turn into silhouettes if only their coverage were kept.
    const colored = fill?.type === "tint" && EMOJI.test(text);
    const parts: Part[] = [];
    const { plate } = content;
    if (plate && plate.color[3] > 0) {
      // All plates are one picture, so see-through ones do not show where they touch.
      const rows = layout.lines.filter((l) => l.text.trim());
      const height = layout.box.height - (layout.lines.length - 1) * size * leading;
      const above = layout.box.y - (layout.lines[0]?.y ?? 0);
      const boxes = rows.map((l) => ({ x: l.x, y: l.y + above, width: l.width, height }));
      const key = `tp:${plate.padding}:${plate.radius}:${id}`;
      const around = grow(union(boxes), plate.padding);
      const tint: Paint = { type: "tint", color: plate.color };
      parts.push(
        ...this.raster(key, around, at, scale, tint, (ctx) => {
          ctx.fillStyle = "#fff";
          for (const row of boxes) {
            const b = grow(row, plate.padding);
            ctx.beginPath();
            ctx.roundRect(b.x, b.y, b.width, b.height, Math.min(plate.radius, b.height / 2));
            ctx.fill();
          }
        }),
      );
    }
    if (fill) {
      const color = colored ? rgba(fill.color) : "#fff";
      parts.push(
        ...this.raster(
          `t:${color}:${id}`,
          ink,
          at,
          scale,
          colored ? { type: "own" } : fill,
          (ctx) => {
            ctx.fillStyle = color;
            each(ctx, (line, x, y) => ctx.fillText(line, x, y));
          },
        ),
      );
    }
    if (stroked && paint.stroke) {
      const key = `ts:${paint.strokeWidth}:${paint.strokeJoin}:${paint.strokeCap}:${id}`;
      const tint: Paint = { type: "tint", color: paint.stroke };
      parts.push(
        ...this.raster(key, ink, at, scale, tint, (ctx) => {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = paint.strokeWidth;
          ctx.lineJoin = paint.strokeJoin;
          ctx.lineCap = paint.strokeCap;
          each(ctx, (line, x, y) => ctx.strokeText(line, x, y));
        }),
      );
    }
    return parts;
  }

  /**
   * One texture per letter (or joined word), drawn once and placed. Fills come first, then all
   * outlines; see-through paint is applied to each of the two as a whole, so letters that touch
   * do not show through each other.
   */
  private atoms(content: TextContent, family: string, at: Placement): Part[] {
    const { size, weight, italic, tracking, paint } = content;
    const ratio = size / LETTER_SIZE;
    const unit = { ...content, size: LETTER_SIZE, tracking: 0 };
    const width = paint.strokeWidth / ratio;
    const face = `${weight}|${italic}|${family}`;
    const layout = textLayout(content, family);
    const atoms = textAtoms(content, family);
    const parts: Part[] = [];
    const add = (stroke: boolean, group: number) => {
      const made: { part: Part; alpha: number }[] = [];
      for (const placed of atoms) {
        if (placed.opacity <= 0) continue;
        const coloured = stroke ? null : atomPaint(content, placed, layout.box, ratio);
        const look = stroke
          ? paint.stroke && { paint: tinted(paint.stroke), alpha: paint.stroke[3] }
          : coloured;
        if (!look || look.alpha <= 0) continue;
        const { atom } = placed;
        const emoji = atom.emoji && look.paint.type === "tint";
        if (emoji && stroke) continue;
        const matrix = multiply(at.matrix, placed.matrix);
        const scale = stepScale(maxScale(matrix));
        if (!(scale > 1e-4) || !invert(matrix)) continue;
        const colour = emoji && look.paint.type === "tint" ? rgba(look.paint.color) : "#fff";
        const spacing = atom.joined ? tracking : 0;
        const key = stroke ? `ls:${width}:${paint.strokeCap}:${paint.strokeJoin}` : `l:${colour}`;
        const drawn = this.raster(
          `${key}|${face}|${spacing}|${atom.rtl ? "r|" : ""}${atom.text}`,
          grow(atom.ink, 2 + (stroke ? width * 2 : 0)),
          { ...at, matrix },
          [scale, scale],
          emoji ? { type: "own" } : look.paint,
          (ctx) => {
            applyFont(ctx, unit, family);
            if (spacing) ctx.letterSpacing = `${spacing * LETTER_SIZE}px`;
            if (atom.rtl) ctx.direction = "rtl";
            ctx.fillStyle = colour;
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = width;
            ctx.lineJoin = paint.strokeJoin;
            ctx.lineCap = paint.strokeCap;
            if (stroke) ctx.strokeText(atom.text, 0, 0);
            else ctx.fillText(atom.text, 0, 0);
          },
        );
        for (const part of drawn) {
          made.push({
            part: {
              ...part,
              matrix: placed.matrix,
              opacity: placed.opacity,
              blur: placed.blur,
              group,
            },
            alpha: look.alpha,
          });
        }
      }
      const most = Math.max(...made.map((m) => m.alpha));
      for (const { part, alpha } of made) {
        parts.push({ ...part, opacity: (part.opacity ?? 1) * (alpha / most), alpha: most });
      }
    };
    if (paint.gradient || paint.fill) add(false, 0);
    if (paint.stroke && paint.stroke[3] > 0 && paint.strokeWidth > 0) add(true, 1);
    return parts;
  }

  /**
   * Draws into a texture at `scale` texels per layer pixel, on a grid through the layer's origin.
   * Something far bigger than the target is drawn only where it can be seen.
   */
  private raster(
    key: string,
    bounds: Box,
    at: Placement,
    scale: readonly [number, number],
    paint: Paint,
    draw: Draw,
  ): Part[] {
    let [sx, sy] = scale;
    const max = this.gpu.limits.maxSize - PAD * 2 - 2;
    let area: Box = bounds;
    const big =
      bounds.width * sx * bounds.height * sy > at.width * at.height * (at.shared ? 4 : 1.5);
    if (big || bounds.width * sx > max || bounds.height * sy > max) {
      const inverse = invert(at.matrix);
      if (!inverse) return [];
      const seen = transformBox(inverse, { x: 0, y: 0, width: at.width, height: at.height });
      // Snapped to a coarse grid, so small movements reuse the same texture.
      const gx = 256 / sx;
      const gy = 256 / sy;
      const x = Math.floor(seen.x / gx) * gx;
      const y = Math.floor(seen.y / gy) * gy;
      const cut = intersect(bounds, {
        x,
        y,
        width: Math.ceil((seen.x + seen.width) / gx) * gx - x,
        height: Math.ceil((seen.y + seen.height) / gy) * gy - y,
      });
      if (!cut) return [];
      area = cut;
      sx = Math.min(sx, max / area.width);
      sy = Math.min(sy, max / area.height);
    }
    const left = Math.floor(area.x * sx);
    const top = Math.floor(area.y * sy);
    const width = Math.max(1, Math.ceil((area.x + area.width) * sx) - left) + PAD * 2;
    const height = Math.max(1, Math.ceil((area.y + area.height) * sy) - top) + PAD * 2;
    const id = `${key}|${sx},${sy},${left},${top},${width},${height}`;
    let entry = this.cache.get(id);
    if (entry) this.cache.delete(id);
    else {
      const canvas = createCanvas(width, height);
      const ctx = context2d(canvas);
      ctx.setTransform(sx, 0, 0, sy, PAD - left, PAD - top);
      draw(ctx);
      const texture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
      texture.flipY = false;
      texture.premultiplyAlpha = true;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      this.gpu.three.initTexture(texture);
      // The chip has the picture now; the canvas memory can go.
      canvas.width = canvas.height = 0;
      this.gpu.handed(width * height * 4);
      const rect = {
        x: (left - PAD) / sx,
        y: (top - PAD) / sy,
        width: width / sx,
        height: height / sy,
      };
      entry = { texture, rect, bytes: width * height * 4, used: 0, call: 0 };
      this.bytes += entry.bytes;
      if (this.bytes > this.budget) this.evict((e) => e.call !== this.call);
    }
    entry.used = this.frame;
    entry.call = this.call;
    this.cache.set(id, entry);
    return [{ texture: entry.texture, rect: entry.rect, paint }];
  }

  endFrame() {
    this.evict((e) => e.used !== this.frame);
    this.frame++;
  }

  /** Drops the longest unused sources until the rest fits the budget. */
  private evict(may: (entry: Entry) => boolean) {
    for (const [key, entry] of this.cache) {
      if (this.bytes <= this.budget) return;
      if (!may(entry)) continue;
      entry.texture.dispose();
      this.bytes -= entry.bytes;
      this.cache.delete(key);
    }
  }

  /** After a lost context the textures are already gone; `free` only for a living one. */
  reset(free = true) {
    if (free) for (const entry of this.cache.values()) entry.texture.dispose();
    this.cache.clear();
    this.bytes = 0;
  }
}

const tinted = ([r, g, b]: Rgba): Paint => ({ type: "tint", color: [r, g, b, 1] });

/** A letter's fill, with how see-through it is taken out of the colour. */
function atomPaint(
  content: TextContent,
  placed: PlacedAtom,
  box: Box,
  ratio: number,
): { paint: Paint; alpha: number } | null {
  const { gradient } = content.paint;
  if (!gradient) {
    return placed.fill && { paint: tinted(placed.fill), alpha: placed.fill[3] };
  }
  const { tint, home } = placed;
  const stops = gradient.stops.map((s) => ({
    at: s.at,
    color: tint ? mixColor(s.color, tint.color, tint.amount) : s.color,
  }));
  const alpha = Math.max(0, ...stops.map((s) => s.color[3]));
  if (alpha <= 0) return null;
  // The gradient stays with the layout, so it is written in the letter's own pixels.
  const local = {
    x: (box.x - home[4]) / ratio,
    y: (box.y - home[5]) / ratio,
    width: box.width / ratio,
    height: box.height / ratio,
  };
  const solid = stops.map((s) => ({
    at: s.at,
    color: [s.color[0], s.color[1], s.color[2], s.color[3] / alpha] as Rgba,
  }));
  return {
    paint: { type: "gradient", gradient: { ...gradient, stops: solid }, box: local },
    alpha,
  };
}

function fillPaint(paint: FramePaint, box: Box): Paint | null {
  if (paint.gradient) return { type: "gradient", gradient: paint.gradient, box };
  return paint.fill && paint.fill[3] > 0 ? { type: "tint", color: paint.fill } : null;
}

export function path2d(paths: Subpath[]): Path2D {
  const path = new Path2D();
  for (const { segments, closed } of paths) {
    const first = segments[0];
    if (!first) continue;
    path.moveTo(...(first[0] as [number, number]));
    for (const [, b, c, d] of segments) path.bezierCurveTo(b[0], b[1], c[0], c[1], d[0], d[1]);
    if (closed) path.closePath();
  }
  return path;
}
