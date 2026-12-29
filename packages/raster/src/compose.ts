/** Puts layers together. The order of work is here once; processor and graphics chip only differ in the steps. */
import { type Adjust, adjuster } from "./adjust.ts";
import { blendInto, mixInto } from "./blend.ts";
import { isEffect } from "./filters/effect-types.ts";
import { runEffects } from "./filters/effects.ts";
import { reach, runFilter } from "./filters/index.ts";
import type { Space } from "./icc.ts";
import { Mips } from "./mips.ts";
import type { BlendMode, Layer, Mask, Picture, PixelLayer } from "./model.ts";
import {
  grow,
  intersect,
  isFine,
  type Rect,
  readFloat,
  readTiles,
  shift,
  TILE,
  type Tile,
  tileKey,
  tileRect,
  tilesIn,
  union,
} from "./surface.ts";
import { placed } from "./transform.ts";

/** What a compositor must be able to do. `B` is a picture buffer, `M` a mask. */
export interface Kernel<B, M> {
  empty(): B;
  copy(b: B): B;
  pixels(layer: PixelLayer): B;
  mask(layer: Layer): M | null;
  /** Draws `src` over `dst` and gives the result back; both are used up. */
  blend(dst: B, src: B, how: Step<M>): B;
  adjust(dst: B, adjust: Adjust, how: Step<M>): B;
  mix(before: B, after: B, opacity: number, mask: M | null): B;
}
export interface Step<M> {
  mode: BlendMode;
  opacity: number;
  mask: M | null;
  /** Only where the backdrop already is. */
  inside: boolean;
}

export function compose<B, M>(p: Picture, k: Kernel<B, M>): B {
  const stack = (ids: readonly string[], start: B): B => {
    let acc = start;
    for (let i = 0; i < ids.length; i++) {
      const layer = p.layers[ids[i] as string];
      if (!layer) continue;
      // Layers clipped to this one follow it directly.
      const followers: Layer[] = [];
      while (i + 1 < ids.length && p.layers[ids[i + 1] as string]?.clipped) {
        followers.push(p.layers[ids[++i] as string] as Layer);
      }
      const shown = followers.filter((f) => f.visible && f.opacity > 0);
      if (layer.kind === "adjust") {
        // There is nothing of its own to clip to, so what follows lies on top as usual.
        for (const one of [layer, ...shown]) {
          if (one.visible && one.opacity > 0)
            acc = draw(acc, one, one.kind === "adjust" ? null : source(one), false);
        }
        continue;
      }
      if (!layer.visible || layer.opacity <= 0) continue;
      if (layer.kind === "group" && layer.blend === "pass-through" && shown.length === 0) {
        const mask = k.mask(layer);
        if (layer.opacity >= 1 && !mask) acc = stack(layer.children, acc);
        else acc = k.mix(acc, stack(layer.children, k.copy(acc)), layer.opacity, mask);
        continue;
      }
      let src = source(layer);
      for (const f of shown) src = draw(src, f, f.kind === "adjust" ? null : source(f), true);
      acc = draw(acc, layer, src, false);
    }
    return acc;
  };
  const source = (layer: Exclude<Layer, { kind: "adjust" }>): B =>
    layer.kind === "pixels" ? k.pixels(layer) : stack(layer.children, k.empty());
  const draw = (dst: B, layer: Layer, src: B | null, inside: boolean): B => {
    const how: Step<M> = {
      mode: layer.blend === "pass-through" ? "normal" : layer.blend,
      opacity: layer.opacity,
      mask: k.mask(layer),
      inside,
    };
    if (layer.kind === "adjust") return k.adjust(dst, layer.adjust, how);
    return k.blend(dst, src as B, how);
  };
  return stack(p.root, k.empty());
}

const UNIT = Float32Array.from({ length: 256 }, (_, i) => i / 255);
export function toFloat(bytes: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = UNIT[bytes[i] as number] as number;
  return out;
}
export function toBytes(px: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i++) out[i] = (px[i] as number) * 255;
  return out;
}

interface Filtered {
  surface: unknown;
  filters: unknown;
  x: number;
  y: number;
  mask: unknown;
  tiles: Map<string, Tile>;
}

/** Whether a mask does anything: one that is off or white all over does not. */
export const hides = (m: Mask | null): m is Mask =>
  Boolean(m?.on && (m.surface.tiles.size || m.surface.fill !== 255));

/** Effects follow the shape the mask leaves, so there the mask is part of the pixels already. */
export const masksItself = (l: Layer): boolean =>
  l.kind === "pixels" && hides(l.mask) && l.filters.some((f) => f.on && isEffect(f));
/** The mask that is still to be applied when a layer is drawn. */
export const maskToDraw = (l: Layer): Mask | null =>
  hides(l.mask) && !masksItself(l) ? l.mask : null;

/** Reads what layers show, at any size: transforms under way and filters included. */
export class LayerReader {
  readonly mips = new Mips();
  /** What the pixels mean; colours of effects are given in sRGB. */
  readonly space: Space;
  private readonly filtered = new Map<string, Filtered>();
  private readonly size: () => { width: number; height: number };

  constructor(size: () => { width: number; height: number }, space: Space = "srgb") {
    this.size = size;
    this.space = space;
  }

  private raw(layer: PixelLayer, level: number, rect: Rect): Uint8ClampedArray {
    const { surface, x, y, placing } = layer;
    if (!placing) return this.mips.read(layer.id, surface, x, y, level, rect);
    return placed(
      (at, area) => this.mips.read(layer.id, surface, x, y, at, area),
      4,
      0,
      placing,
      rect,
      level,
    );
  }

  mask(owner: string, m: Mask, placing: PixelLayer["placing"], level: number, rect: Rect) {
    const read = (at: number, area: Rect) =>
      this.mips.read(`${owner}/mask`, m.surface, m.x, m.y, at, area);
    return placing ? placed(read, 1, m.surface.fill, placing, rect, level) : read(level, rect);
  }

  /** RGBA bytes of a layer inside `rect`, in pixels of `level`. */
  pixels(layer: PixelLayer, level: number, rect: Rect): Uint8ClampedArray {
    if (!layer.filters.some((f) => f.on)) return this.raw(layer, level, rect);
    if (layer.placing) return this.filter(layer, level, rect);
    let held = this.filtered.get(layer.id);
    if (
      !held ||
      held.surface !== layer.surface ||
      held.filters !== layer.filters ||
      held.x !== layer.x ||
      held.y !== layer.y ||
      held.mask !== layer.mask
    ) {
      held = {
        surface: layer.surface,
        filters: layer.filters,
        x: layer.x,
        y: layer.y,
        mask: layer.mask,
        tiles: new Map(),
      };
      this.filtered.set(layer.id, held);
    }
    const key = (tx: number, ty: number) => `${level}:${tileKey(tx, ty)}`;
    const { tiles } = held;
    let need: Rect | null = null;
    for (const [tx, ty] of tilesIn(rect)) {
      if (!tiles.has(key(tx, ty))) need = need ? union(need, tileRect(tx, ty)) : tileRect(tx, ty);
    }
    if (need) {
      // Bounded: a zoomed-in walk over a large picture must not collect all of it.
      if (tiles.size > 256) tiles.clear();
      // One block at a time; together they share the pixels around them.
      const px = this.filter(layer, level, need);
      for (const [tx, ty] of tilesIn(need)) {
        const tile = new Uint8ClampedArray(TILE * TILE * 4);
        for (let row = 0; row < TILE; row++) {
          const from = ((ty * TILE - need.y + row) * need.width + tx * TILE - need.x) * 4;
          tile.set(px.subarray(from, from + TILE * 4), row * TILE * 4);
        }
        tiles.set(key(tx, ty), tile);
      }
    }
    const out = new Uint8ClampedArray(rect.width * rect.height * 4);
    readTiles((tx, ty) => tiles.get(key(tx, ty)), 4, 0, rect, out);
    return out;
  }

  /** Filters look around each pixel, so they run once over all of `rect` before it is cut up. */
  prepare(p: Picture, level: number, rect: Rect): void {
    for (const l of Object.values(p.layers)) {
      if (l.kind === "pixels" && !l.placing && l.visible && l.filters.some((f) => f.on)) {
        this.pixels(l, level, rect);
      }
    }
  }

  /** Pixels changed in place (a stroke under way), so filtered copies are out of date. */
  stale(layerId: string): void {
    this.filtered.delete(layerId);
  }

  /** From 0 to 1, as fine as the layer has it, which at full size may be 16 bits. */
  floats(layer: PixelLayer, level: number, rect: Rect): Float32Array {
    if (level > 0 || layer.placing || !isFine(layer.surface))
      return toFloat(this.pixels(layer, level, rect));
    if (layer.filters.some((f) => f.on)) return this.filterFloat(layer, 0, rect);
    return readFloat(layer.surface, shift(rect, -layer.x, -layer.y));
  }
  private rawFloat(layer: PixelLayer, level: number, rect: Rect): Float32Array {
    return level === 0 && !layer.placing && isFine(layer.surface)
      ? readFloat(layer.surface, shift(rect, -layer.x, -layer.y))
      : toFloat(this.raw(layer, level, rect));
  }

  private filter(layer: PixelLayer, level: number, rect: Rect): Uint8ClampedArray {
    return toBytes(this.filterFloat(layer, level, rect));
  }
  private filterFloat(layer: PixelLayer, level: number, rect: Rect): Float32Array {
    const k = 2 ** level;
    const size = this.size();
    const full = {
      x: 0,
      y: 0,
      width: Math.ceil(size.width / k),
      height: Math.ceil(size.height / k),
    };
    const scale = 1 / k;
    const about = { scale, fullWidth: size.width / k, fullHeight: size.height / k };
    const effects = layer.filters.filter((f) => f.on).filter(isEffect);
    const pad = layer.filters.reduce((sum, f) => sum + (isEffect(f) ? 0 : reach(f, about)), 0);
    const inner = intersect(rect, full);
    const out = new Float32Array(rect.width * rect.height * 4);
    if (inner.width <= 0 || inner.height <= 0) return out;
    // Past the picture's edge its edge pixels repeat, or a blur would let the ground shine through.
    let area = intersect(grow(inner, pad), full);
    let px = this.rawFloat(layer, level, area);
    for (const f of layer.filters) runFilter(f, px, { ...area, ...about });
    if (effects.length > 0) {
      // A shape that ends at the picture's edge has its outline there, so the edge does not repeat.
      const far = grow(inner, Math.max(...effects.map((f) => reach(f, about))));
      const all = this.rawFloat(layer, level, far);
      const both = intersect(area, far);
      for (let y = both.y; y < both.y + both.height; y++) {
        const from = ((y - area.y) * area.width + both.x - area.x) * 4;
        const to = ((y - far.y) * far.width + both.x - far.x) * 4;
        all.set(px.subarray(from, from + both.width * 4), to);
      }
      area = far;
      px = all;
      if (masksItself(layer) && layer.mask) {
        const m = this.mask(layer.id, layer.mask, layer.placing, level, area);
        for (let i = 0; i < m.length; i++) {
          px[i * 4 + 3] = ((px[i * 4 + 3] as number) * (m[i] as number)) / 255;
        }
      }
      runEffects(effects, px, { ...area, ...about }, this.space);
    }
    for (let y = 0; y < inner.height; y++) {
      const from = ((inner.y - area.y + y) * area.width + inner.x - area.x) * 4;
      const to = ((inner.y - rect.y + y) * rect.width + inner.x - rect.x) * 4;
      out.set(px.subarray(from, from + inner.width * 4), to);
    }
    return out;
  }

  /** Drops copies of layers that are gone. */
  keep(p: Picture): void {
    const ids = new Set([
      "selection",
      ...Object.keys(p.layers).flatMap((id) => [id, `${id}/mask`]),
    ]);
    this.mips.keep(ids);
    for (const id of this.filtered.keys()) if (!ids.has(id)) this.filtered.delete(id);
  }

  get bytes(): number {
    let sum = this.mips.bytes;
    for (const { tiles } of this.filtered.values()) sum += tiles.size * TILE * TILE * 4;
    return sum;
  }
}

class CpuKernel implements Kernel<Float32Array, Float32Array> {
  private readonly reader: LayerReader;
  private readonly rect: Rect;
  private readonly level: number;
  /** Buffers nothing has been drawn on yet. */
  private readonly clear = new WeakSet<Float32Array>();

  constructor(reader: LayerReader, rect: Rect, level: number) {
    this.reader = reader;
    this.rect = rect;
    this.level = level;
  }
  empty() {
    const made = new Float32Array(this.rect.width * this.rect.height * 4);
    this.clear.add(made);
    return made;
  }
  copy(b: Float32Array) {
    const made = b.slice();
    if (this.clear.has(b)) this.clear.add(made);
    return made;
  }
  pixels(layer: PixelLayer) {
    return this.reader.floats(layer, this.level, this.rect);
  }
  mask(layer: Layer) {
    const mask = maskToDraw(layer);
    if (!mask) return null;
    const placing = layer.kind === "pixels" ? layer.placing : undefined;
    return toFloat(this.reader.mask(layer.id, mask, placing, this.level, this.rect));
  }
  blend(dst: Float32Array, src: Float32Array, how: Step<Float32Array>) {
    if (this.clear.has(dst)) {
      if (!how.inside && how.opacity >= 1 && !how.mask && how.mode !== "dissolve") return src;
      this.clear.delete(dst);
    }
    blendInto(dst, src, { ...how, x: this.rect.x, y: this.rect.y, width: this.rect.width });
    return dst;
  }
  adjust(dst: Float32Array, adjust: Adjust, how: Step<Float32Array>) {
    if (how.mode === "normal" && how.opacity >= 1 && !how.mask) {
      adjuster(adjust)(dst);
      return dst;
    }
    const src = dst.slice();
    adjuster(adjust)(src);
    for (let i = 3; i < src.length; i += 4) src[i] = 1;
    return this.blend(dst, src, { ...how, inside: true });
  }
  mix(before: Float32Array, after: Float32Array, opacity: number, mask: Float32Array | null) {
    mixInto(before, after, opacity, mask);
    return before;
  }
}

/** The finished picture inside `rect`, in pixels of `level`, as RGBA bytes. */
export function renderCpu(p: Picture, reader: LayerReader, rect: Rect, level: number) {
  return renderInto(
    new Uint8ClampedArray(rect.width * rect.height * 4),
    255,
    p,
    reader,
    rect,
    level,
  );
}
/** The same at full size with 16 bits a channel. */
export const renderFine = (p: Picture, reader: LayerReader, rect: Rect): Uint16Array =>
  renderInto(new Uint16Array(rect.width * rect.height * 4), 65535, p, reader, rect, 0);

function renderInto<T extends Uint8ClampedArray | Uint16Array>(
  out: T,
  top: number,
  p: Picture,
  reader: LayerReader,
  rect: Rect,
  level: number,
): T {
  // An array of bytes rounds by itself; one of 16 bits cuts off, and does not stop at its ends.
  const fine = top > 255;
  reader.prepare(p, level, rect);
  // In parts that fit the processor's cache, which is several times faster than all at once.
  const [w, h] = [512, 128];
  for (let y = 0; y < rect.height; y += h) {
    for (let x = 0; x < rect.width; x += w) {
      const part = {
        x: rect.x + x,
        y: rect.y + y,
        width: Math.min(w, rect.width - x),
        height: Math.min(h, rect.height - y),
      };
      const px = compose(p, new CpuKernel(reader, part, level));
      for (let row = 0, i = 0; row < part.height; row++) {
        let o = ((y + row) * rect.width + x) * 4;
        for (let n = part.width * 4; n > 0; n--) {
          const v = (px[i++] as number) * top;
          out[o++] = fine ? (v <= 0 ? 0 : v >= top ? top : v + 0.5) : v;
        }
      }
    }
  }
  return out;
}

/** Where two pictures look different, or null when it could be anywhere. */
export function dirty(a: Picture, b: Picture, changed: (x: Layer, y: Layer) => Rect[] | null) {
  if (a === b) return [];
  if (a.width !== b.width || a.height !== b.height) return null;
  if (a.root.length !== b.root.length || a.root.some((id, i) => b.root[i] !== id)) return null;
  const ids = Object.keys(a.layers);
  if (ids.length !== Object.keys(b.layers).length) return null;
  const out: Rect[] = [];
  for (const id of ids) {
    const x = a.layers[id] as Layer;
    const y = b.layers[id];
    if (!y) return null;
    if (x === y) continue;
    const rects = changed(x, y);
    if (!rects) return null;
    out.push(...rects);
  }
  return out;
}
