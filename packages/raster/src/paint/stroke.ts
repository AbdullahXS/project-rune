/** One stroke of any painting tool, from the first touch to letting go. */
import { blendInto } from "../blend.ts";
import { toFloat } from "../compose.ts";
import type { BlendMode } from "../model.ts";
import { touch } from "../shelf.ts";
import {
  grow,
  intersect,
  isEmpty,
  NOWHERE,
  outward,
  type Rect,
  readRect,
  type Surface,
  shift,
  TILE,
  tileKey,
  tileRect,
  tilesIn,
  union,
  Writer,
} from "../surface.ts";
import {
  type Brush,
  type Dab,
  Path,
  PROFILE_STEPS,
  profile,
  type Sample,
  TEXTURE_SIDE,
  textureOf,
} from "./brush.ts";
import { contentFill, heal } from "./heal.ts";

type Rgb = readonly [number, number, number];
export type StrokeTool =
  /** On a mask the colour's brightness counts. */
  | { kind: "paint"; color: Rgb }
  | { kind: "erase" }
  | { kind: "dodge" | "burn"; range: "shadows" | "midtones" | "highlights"; exposure: number }
  | { kind: "smudge"; strength: number }
  /** `from` minus the place painted; `read` gives the pixels as they were before the stroke. */
  | { kind: "clone" | "heal"; dx: number; dy: number; read: (area: Rect) => Uint8ClampedArray }
  | { kind: "spot"; read: (area: Rect) => Uint8ClampedArray };

export interface StrokeOptions {
  surface: Surface;
  /** Where the surface lies in the picture. */
  x: number;
  y: number;
  brush: Brush;
  tool: StrokeTool;
  /** The picture; nothing is painted outside it. */
  within: Rect;
  selection: Surface | null;
  /** Only colour changes, opacity stays. */
  lockAlpha?: boolean;
  seed?: number;
}

/** What `blendInto` does in normal mode, without its copies: this is most of all painting. */
function paintOver(px: Uint8ClampedArray, cover: Float32Array, color: Rgb): void {
  const r = color[0] * 255;
  const g = color[1] * 255;
  const b = color[2] * 255;
  for (let i = 0, o = 0; i < cover.length; i++, o += 4) {
    const s = cover[i] as number;
    if (s <= 0) continue;
    const under = ((px[o + 3] as number) / 255) * (1 - s);
    const a = s + under;
    px[o] = (r * s + (px[o] as number) * under) / a;
    px[o + 1] = (g * s + (px[o + 1] as number) * under) / a;
    px[o + 2] = (b * s + (px[o + 2] as number) * under) / a;
    px[o + 3] = a * 255;
  }
}

export class Stroke {
  private readonly o: StrokeOptions;
  private readonly writer: Writer;
  private readonly path: Path;
  /** How much of each pixel the stroke has covered so far. */
  private readonly cover = new Map<number, Float32Array>();
  private carried: { px: Float32Array; side: number } | null = null;
  private area: Rect = NOWHERE;

  constructor(o: StrokeOptions) {
    this.o = o;
    this.writer = new Writer(o.surface);
    this.path = new Path(o.brush, o.seed ?? 1);
  }

  /** The surface with the stroke so far. */
  get live(): Surface {
    return this.writer.live;
  }

  /** Returns the part of the picture that changed. */
  add(samples: readonly Sample[]): Rect {
    return this.draw(samples.flatMap((s) => this.path.add(s)));
  }

  finish(): { surface: Surface; area: Rect } {
    this.draw(this.path.finish());
    const { tool } = this.o;
    if ((tool.kind === "heal" || tool.kind === "spot") && !isEmpty(this.area)) this.mend();
    return { surface: this.writer.done(), area: this.area };
  }

  private draw(dabs: readonly Dab[]): Rect {
    let changed = NOWHERE;
    for (const dab of dabs) {
      const r = this.o.tool.kind === "smudge" ? this.smudge(dab) : this.stamp(dab);
      changed = union(changed, r);
    }
    if (isEmpty(changed)) return changed;
    if (this.o.tool.kind !== "smudge") this.apply(changed);
    this.area = union(this.area, changed);
    return changed;
  }

  private boxOf(dab: Dab): Rect {
    const r = dab.radius + 1;
    return intersect(
      outward({ x: dab.x - r, y: dab.y - r, width: r * 2, height: r * 2 }),
      this.o.within,
    );
  }

  /** Calls `each` with the strength of the dab at every pixel it touches. */
  private over(dab: Dab, box: Rect, each: (x: number, y: number, v: number) => void): void {
    const { brush } = this.o;
    const table = profile(brush.hardness, dab.radius);
    const texture = textureOf(brush.texture);
    const depth = brush.textureDepth;
    const a = (dab.angle * Math.PI) / 180;
    const reach = dab.radius + 0.5;
    const cos = Math.cos(a) / reach;
    const sin = Math.sin(a) / reach;
    const flat = 1 / Math.max(0.02, dab.roundness);
    for (let y = box.y; y < box.y + box.height; y++) {
      const dy = y + 0.5 - dab.y;
      for (let x = box.x; x < box.x + box.width; x++) {
        const dx = x + 0.5 - dab.x;
        const u = dx * cos + dy * sin;
        const v = (dy * cos - dx * sin) * flat;
        const d = u * u + v * v;
        if (d >= 1) continue;
        let k = table[(d * PROFILE_STEPS) | 0] as number;
        if (texture) {
          const t = texture[(y & (TEXTURE_SIDE - 1)) * TEXTURE_SIDE + (x & (TEXTURE_SIDE - 1))];
          k *= 1 - depth + depth * (t as number);
        }
        if (k > 0) each(x, y, k);
      }
    }
  }

  private stamp(dab: Dab): Rect {
    const box = this.boxOf(dab);
    if (isEmpty(box)) return box;
    // The same as `over`, tile by tile and without a call for every pixel: a large brush covers a
    // million of them at once.
    const { brush } = this.o;
    const table = profile(brush.hardness, dab.radius);
    const texture = textureOf(brush.texture);
    const depth = brush.textureDepth;
    const { flow } = dab;
    const a = (dab.angle * Math.PI) / 180;
    const reach = dab.radius + 0.5;
    const cos = Math.cos(a) / reach;
    const sin = Math.sin(a) / reach;
    const flat = 1 / Math.max(0.02, dab.roundness);
    const [ux, vx] = [cos, -sin * flat];
    for (const [tx, ty] of tilesIn(box)) {
      const part = intersect(box, tileRect(tx, ty));
      const key = tileKey(tx, ty);
      let tile = this.cover.get(key);
      if (!tile) {
        tile = new Float32Array(TILE * TILE);
        this.cover.set(key, tile);
      }
      const end = part.x + part.width;
      for (let y = part.y; y < part.y + part.height; y++) {
        const dy = y + 0.5 - dab.y;
        const u0 = dy * sin;
        const v0 = dy * cos * flat;
        const row = (y & (TEXTURE_SIDE - 1)) * TEXTURE_SIDE;
        let i = (y - ty * TILE) * TILE + part.x - tx * TILE;
        for (let x = part.x; x < end; x++, i++) {
          const now = tile[i] as number;
          if (now >= 1) continue;
          const dx = x + 0.5 - dab.x;
          const u = dx * ux + u0;
          const v = dx * vx + v0;
          const d = u * u + v * v;
          if (d >= 1) continue;
          let k = table[(d * PROFILE_STEPS) | 0] as number;
          if (texture) {
            k *= 1 - depth + depth * (texture[row + (x & (TEXTURE_SIDE - 1))] as number);
          }
          tile[i] = now + (1 - now) * k * flow;
        }
      }
    }
    return box;
  }

  /** Coverage inside `rect`, with the stroke's opacity and the selection taken in. */
  private coverage(rect: Rect, opacity: number): Float32Array {
    const out = new Float32Array(rect.width * rect.height);
    for (const [tx, ty] of tilesIn(rect)) {
      const tile = this.cover.get(tileKey(tx, ty));
      if (!tile) continue;
      const part = intersect(rect, tileRect(tx, ty));
      for (let y = part.y; y < part.y + part.height; y++) {
        let i = (y - ty * TILE) * TILE + part.x - tx * TILE;
        let o = (y - rect.y) * rect.width + part.x - rect.x;
        for (let x = 0; x < part.width; x++) out[o++] = (tile[i++] as number) * opacity;
      }
    }
    const { selection } = this.o;
    if (selection) {
      const s = readRect(selection, rect);
      for (let i = 0; i < out.length; i++) out[i] = ((out[i] as number) * (s[i] as number)) / 255;
    }
    return out;
  }

  private before(rect: Rect): Uint8ClampedArray {
    return readRect(this.o.surface, shift(rect, -this.o.x, -this.o.y));
  }

  private write(rect: Rect, px: Uint8ClampedArray): void {
    const own = shift(rect, -this.o.x, -this.o.y);
    this.writer.write(own, px);
    for (const [tx, ty] of tilesIn(own)) touch(this.writer.tile(tx, ty));
  }

  /** Works the changed part out afresh from the pixels before the stroke. */
  private apply(rect: Rect): void {
    const { tool, brush, surface } = this.o;
    const cover = this.coverage(rect, brush.opacity);
    const px = this.before(rect);
    if (surface.channels === 1) {
      const to =
        tool.kind === "paint"
          ? (0.2126 * tool.color[0] + 0.7152 * tool.color[1] + 0.0722 * tool.color[2]) * 255
          : tool.kind === "erase"
            ? 0
            : null;
      if (to === null) return;
      for (let i = 0; i < px.length; i++) {
        px[i] = (px[i] as number) + (to - (px[i] as number)) * (cover[i] as number);
      }
      this.write(rect, px);
      return;
    }
    const alpha = this.o.lockAlpha ? px.slice() : null;
    if (tool.kind === "erase") {
      for (let i = 0; i < cover.length; i++) {
        px[i * 4 + 3] = (px[i * 4 + 3] as number) * (1 - (cover[i] as number));
      }
    } else if (tool.kind === "dodge" || tool.kind === "burn") {
      this.tone(px, cover, tool);
    } else if (tool.kind === "paint" && brush.blend === "normal") {
      paintOver(px, cover, tool.color);
    } else {
      const dst = toFloat(px);
      const src = new Float32Array(dst.length);
      if (tool.kind === "clone" || tool.kind === "heal") {
        const from = tool.read(shift(rect, tool.dx, tool.dy));
        for (let i = 0; i < cover.length; i++) {
          for (let c = 0; c < 4; c++) src[i * 4 + c] = (from[i * 4 + c] as number) / 255;
          src[i * 4 + 3] = (src[i * 4 + 3] as number) * (cover[i] as number);
        }
      } else {
        // The healing spot shows as a shade until it is filled.
        const [r, g, b] = tool.kind === "paint" ? tool.color : [0, 0, 0];
        const k = tool.kind === "spot" ? 0.45 : 1;
        for (let i = 0; i < cover.length; i++) {
          src[i * 4] = r as number;
          src[i * 4 + 1] = g as number;
          src[i * 4 + 2] = b as number;
          src[i * 4 + 3] = (cover[i] as number) * k;
        }
      }
      blendInto(dst, src, {
        mode:
          tool.kind === "paint" || tool.kind === "clone" ? (brush.blend as BlendMode) : "normal",
        opacity: 1,
        mask: null,
        x: rect.x,
        y: rect.y,
        width: rect.width,
      });
      for (let i = 0; i < px.length; i++) px[i] = (dst[i] as number) * 255;
    }
    if (alpha) for (let i = 3; i < px.length; i += 4) px[i] = alpha[i] as number;
    this.write(rect, px);
  }

  private tone(
    px: Uint8ClampedArray,
    cover: Float32Array,
    tool: Extract<StrokeTool, { kind: "dodge" | "burn" }>,
  ): void {
    for (let i = 0; i < cover.length; i++) {
      const k = (cover[i] as number) * tool.exposure;
      if (k <= 0) continue;
      const o = i * 4;
      const l =
        ((px[o] as number) * 0.2126 +
          (px[o + 1] as number) * 0.7152 +
          (px[o + 2] as number) * 0.0722) /
        255;
      const share =
        tool.range === "shadows"
          ? (1 - l) ** 2
          : tool.range === "highlights"
            ? l * l
            : 1 - (2 * l - 1) ** 2 * 0.75;
      for (let c = 0; c < 3; c++) {
        const v = (px[o + c] as number) / 255;
        const to =
          tool.kind === "dodge" ? v + (1 - v) * v * share * k * 1.6 : v - v * share * k * 0.6;
        px[o + c] = to * 255;
      }
    }
  }

  /** The dab carries paint along and mixes it with what it meets. */
  private smudge(dab: Dab): Rect {
    const { tool, x: ox, y: oy, surface } = this.o;
    if (tool.kind !== "smudge" || surface.channels !== 4) return NOWHERE;
    const side = Math.ceil(dab.radius * 2) + 3;
    const cx = Math.round(dab.x);
    const cy = Math.round(dab.y);
    const half = side >> 1;
    const all: Rect = { x: cx - half, y: cy - half, width: side, height: side };
    const here = toFloat(readRect(this.writer.live, shift(all, -ox, -oy)));
    for (let i = 0; i < here.length; i += 4) {
      const a = here[i + 3] as number;
      for (let c = 0; c < 3; c++) here[i + c] = (here[i + c] as number) * a;
    }
    if (!this.carried || this.carried.side !== side) this.carried = { px: here.slice(), side };
    const { px: held } = this.carried;
    const box = intersect(all, this.o.within);
    if (isEmpty(box)) return box;
    const select = this.o.selection ? readRect(this.o.selection, box) : null;
    this.over({ ...dab, x: cx, y: cy }, box, (x, y, v) => {
      const i = ((y - all.y) * side + x - all.x) * 4;
      const s = select ? (select[(y - box.y) * box.width + x - box.x] as number) / 255 : 1;
      const k = v * tool.strength * s;
      for (let c = 0; c < 4; c++) {
        const to = (here[i + c] as number) * (1 - k) + (held[i + c] as number) * k;
        here[i + c] = to;
      }
    });
    held.set(here);
    const out = new Uint8ClampedArray(box.width * box.height * 4);
    for (let y = 0; y < box.height; y++) {
      for (let x = 0; x < box.width; x++) {
        const i = ((box.y - all.y + y) * side + box.x - all.x + x) * 4;
        const o = (y * box.width + x) * 4;
        const a = here[i + 3] as number;
        if (a <= 0) continue;
        for (let c = 0; c < 3; c++) out[o + c] = ((here[i + c] as number) / a) * 255;
        out[o + 3] = a * 255;
      }
    }
    this.write(box, out);
    return box;
  }

  /** Healing happens once the whole stroke is known: its rim decides the tone of the inside. */
  private mend(): void {
    const { tool, within } = this.o;
    const area = intersect(grow(this.area, 3), within);
    const cover = this.coverage(area, this.o.brush.opacity);
    const before = this.before(area);
    let after: Uint8ClampedArray;
    if (tool.kind === "heal") {
      const from = tool.read(shift(area, tool.dx, tool.dy));
      const here = tool.read(area);
      after = heal(here, from, cover, area.width, area.height);
    } else if (tool.kind === "spot") {
      const hole = Uint8Array.from(cover, (v) => (v > 0.02 ? 1 : 0));
      after = contentFill(tool.read, hole, area, within);
    } else return;
    for (let i = 0; i < cover.length; i++) {
      const k = Math.min(1, (cover[i] as number) * (tool.kind === "spot" ? 1.5 : 1));
      if (k <= 0) continue;
      const o = i * 4;
      const a = before[o + 3] as number;
      for (let c = 0; c < 3; c++) {
        const was = a ? (before[o + c] as number) : (after[o + c] as number);
        before[o + c] = was + ((after[o + c] as number) - was) * k;
      }
      before[o + 3] = Math.max(a, (after[o + 3] as number) * k);
    }
    this.write(area, before);
  }
}
