/**
 * An open picture: what can be done to it, and its history. Knows nothing of screens, files or
 * threads. Every method that changes the picture leaves exactly one step in the history, or, for
 * steps with the same `key`, one for all of them.
 */
import { ADJUST_NAMES, type Adjust } from "./adjust.ts";
import { dirty, LayerReader, masksItself, renderCpu, renderFine } from "./compose.ts";
import { type Filter, reach } from "./filters/index.ts";
import type { Space } from "./icc.ts";
import {
  type AdjustLayer,
  adjustLayer,
  type BlendMode,
  duplicateLayer,
  groupLayer,
  groupLayers,
  insertLayer,
  type Layer,
  layerId,
  type Mask,
  moveLayer,
  type Picture,
  type PixelLayer,
  parentOf,
  patchLayer,
  pixelLayer,
  removeLayer,
  siblings,
  surfacesOf,
  ungroupLayer,
  weigh,
  within,
  withLayer,
} from "./model.ts";
import type { Brush, Sample } from "./paint/brush.ts";
import {
  cover,
  erase,
  flat,
  type GradientShape,
  type GradientStop,
  gradient,
  redEye,
} from "./paint/fill.ts";
import { contentFill } from "./paint/heal.ts";
import { Stroke, type StrokeTool } from "./paint/stroke.ts";
import {
  type Combine,
  combine,
  cropTo,
  everything,
  expand,
  feather,
  fromAlpha,
  invert,
  type Refine,
  refine,
  smooth,
} from "./select/ops.ts";
import { ellipse, polygon, rectangle } from "./select/shapes.ts";
import { findSubject } from "./select/subject.ts";
import { colourRange, type ReadTile, wand, wire } from "./select/wand.ts";
import { copyTiles, inMemory, nameAt, type Shelf } from "./shelf.ts";
import {
  after,
  filled,
  type LayerSource,
  type Matrix,
  matrixOfPlacing,
  moved,
  nestedIn,
  STAYS,
  sourceOf,
  type TextSpec,
  TextSpecSchema,
  wholeMatrix,
} from "./source.ts";
import {
  blank,
  changed,
  contentBounds,
  fineOf,
  fromPixels,
  fromPixels16,
  grow,
  intersect,
  isEmpty,
  isFine,
  type Rect,
  readRect,
  type Surface,
  shift,
  type Tile,
  tileRect,
  union,
} from "./surface.ts";
import { bake, cornersOf, type Placing, type Point, placedBounds, turned } from "./transform.ts";

export const MAX_SIDE = 16384;
export const MAX_PIXELS = 100_000_000;
const STEPS = 100;

interface Step {
  label: string;
  picture: Picture;
  active: string;
  key?: string | undefined;
}
export type Target = "pixels" | "mask";
export type LayerPatch = Partial<Pick<Layer, "name" | "visible" | "opacity" | "clipped">> & {
  blend?: BlendMode | "pass-through";
};
export interface SelectOptions {
  how: Combine;
  feather?: number;
}
/** A tool cannot do its work here; the message is for the person. */
export class Refusal extends Error {}

/** Draws the finished picture; replaced by the graphics chip's where there is one. */
export type Render = (
  p: Picture,
  reader: LayerReader,
  rect: Rect,
  level: number,
) => Uint8ClampedArray;

export class Editor {
  private steps: Step[];
  private at = 0;
  /** What is shown while something is being tried out; null: the last step. */
  private trying: Picture | null = null;
  private stroke: { stroke: Stroke; id: string; target: Target; label: string } | null = null;
  private moving: {
    base: Picture;
    ids: string[];
    cut: string | null;
    into: string;
    label: string;
  } | null = null;
  target: Target = "pixels";
  readonly reader: LayerReader;
  /** Told about every visible change; null: anywhere. */
  onDirty: (rects: Rect[] | null) => void = () => {};
  onProgress: (share: number) => void = () => {};
  /** Bytes the history may hold on to. */
  budget: number;
  /** Bytes the picture itself may have in memory, where there is a disk for the rest. */
  room = 768 * 1024 * 1024;
  /** Where tiles go that memory has no room for. Without it the oldest steps are let go. */
  shelf: Shelf | null = null;
  /** Surfaces somebody else holds on to, such as the original's. */
  also: () => Iterable<Surface> = () => [];

  constructor(
    picture: Picture,
    active?: string,
    label = "Open",
    budget = 384 * 1024 * 1024,
    space: Space = "srgb",
  ) {
    this.steps = [{ label, picture, active: active ?? picture.root.at(-1) ?? "" }];
    this.budget = budget;
    this.reader = new LayerReader(() => this.shown, space);
  }

  // ── state ──────────────────────────────────────────────────────────────────
  private get step(): Step {
    return this.steps[this.at] as Step;
  }
  get picture(): Picture {
    return this.step.picture;
  }
  get shown(): Picture {
    return this.trying ?? this.picture;
  }
  get active(): string {
    return this.step.active;
  }
  get layer(): Layer | undefined {
    return this.shown.layers[this.active];
  }
  get frame(): Rect {
    return { x: 0, y: 0, width: this.shown.width, height: this.shown.height };
  }
  get busy(): "stroke" | "transform" | null {
    return this.stroke ? "stroke" : this.moving ? "transform" : null;
  }
  get history(): { labels: string[]; at: number } {
    return { labels: this.steps.map((s) => s.label), at: this.at };
  }
  /** Bytes of tiles, now and in the history. */
  get bytes(): { picture: number; history: number; cache: number } {
    const seen = new Set<object>();
    const now = weigh([this.picture], seen);
    return {
      picture: now,
      history: weigh(
        this.steps.map((s) => s.picture),
        seen,
      ),
      cache: this.reader.bytes,
    };
  }

  private tell(before: Picture, after: Picture): void {
    this.onDirty(
      dirty(before, after, (x, y) => {
        if (x.kind !== y.kind) return null;
        const keys = new Set([...Object.keys(x), ...Object.keys(y)]) as Set<keyof Layer>;
        const rects: Rect[] = [];
        for (const key of keys) {
          if (x[key] === y[key] || key === "name") continue;
          if ((key as string) === "surface" && x.kind === "pixels" && y.kind === "pixels") {
            const size = { scale: 1, fullWidth: after.width, fullHeight: after.height };
            const pad = y.filters.reduce((sum, f) => sum + reach(f, size), 0);
            for (const r of changed(x.surface, y.surface))
              rects.push(grow(shift(r, y.x, y.y), pad));
          } else if (key === "mask" && x.mask && y.mask) {
            const [a, b] = [x.mask, y.mask];
            if (a.x !== b.x || a.y !== b.y || a.on !== b.on || a.surface.fill !== b.surface.fill)
              return null;
            const size = { scale: 1, fullWidth: after.width, fullHeight: after.height };
            const pad =
              y.kind === "pixels" && masksItself(y)
                ? y.filters.reduce((sum, f) => sum + reach(f, size), 0)
                : 0;
            for (const r of changed(a.surface, b.surface))
              rects.push(grow(shift(r, b.x, b.y), pad));
          } else return null;
        }
        return rects;
      }),
    );
  }

  private commit(
    label: string,
    picture: Picture,
    options: { active?: string; key?: string | undefined } = {},
  ): void {
    const before = this.shown;
    const active = options.active ?? this.active;
    const last = this.step;
    const step = { label, picture, active, key: options.key };
    this.trying = null;
    if (
      options.key !== undefined &&
      last.key === options.key &&
      this.at === this.steps.length - 1
    ) {
      this.steps[this.at] = step;
    } else {
      this.steps.splice(this.at + 1);
      this.steps.push(step);
      if (this.steps.length > STEPS) this.steps.shift();
      this.at = this.steps.length - 1;
    }
    this.trim();
    this.settle();
    this.tell(before, picture);
  }

  /** Puts on the disk what memory has no room for: first old steps, then what is not in sight. */
  private store(shelf: Shelf): void {
    const size = (t: Tile) => t.byteLength + (fineOf(t)?.byteLength ?? 0);
    const now = new Set<Tile>();
    let current = 0;
    for (const s of surfacesOf(this.picture))
      for (const t of inMemory(s)) {
        if (now.has(t)) continue;
        now.add(t);
        current += size(t);
      }
    // The steps from the nearest to the farthest, then what others hold.
    const near = this.steps
      .map((s, i) => ({ p: s.picture, far: Math.abs(i - this.at) }))
      .sort((a, b) => a.far - b.far);
    const seen = new Set(now);
    const old: Tile[] = [];
    let past = 0;
    let kept = 0;
    const count = (s: Surface) => {
      for (const t of inMemory(s)) {
        if (seen.has(t)) continue;
        seen.add(t);
        past += size(t);
        // Down to the half, so that not every step has something to put away.
        if (past > this.budget / 2) old.push(t);
        else kept += size(t);
      }
    };
    for (const { p } of near) for (const s of surfacesOf(p)) count(s);
    const others = [...this.also()];
    for (const s of others) count(s);
    const away = new Set<Tile>(kept < past && past > this.budget ? old : []);

    if (current > this.room) {
      const layers: { l: Layer; seen: boolean }[] = [];
      const walk = (ids: readonly string[], shown: boolean) => {
        for (const id of ids) {
          const l = this.picture.layers[id];
          if (!l) continue;
          layers.push({ l, seen: shown && l.visible });
          if (l.kind === "group") walk(l.children, shown && l.visible);
        }
      };
      walk(this.picture.root, true);
      layers.sort((a, b) => Number(a.seen) - Number(b.seen));
      for (const { l } of layers) {
        if (l.id === this.active || current <= this.room * 0.75) continue;
        for (const s of surfacesOf({ ...this.picture, selection: null, layers: { [l.id]: l } }))
          for (const t of inMemory(s)) {
            if (away.has(t)) continue;
            away.add(t);
            current -= size(t);
          }
      }
    }
    if (away.size === 0) return;
    const all = new Set<Surface>(others);
    for (const { p } of near) for (const s of surfacesOf(p)) all.add(s);
    shelf.putAway(away, all);
  }

  /** Lets go of the oldest steps when together they hold too much. */
  private trim(): void {
    if (this.shelf && !this.shelf.full) this.store(this.shelf);
    let from = this.steps.length - 1;
    const seen = new Set<object>();
    let sum = 0;
    for (let i = this.steps.length - 1; i >= 0; i--) {
      sum += weigh([(this.steps[i] as Step).picture], seen);
      if (sum - weigh([this.picture]) > this.budget && i < this.at) break;
      from = i;
    }
    if (from > 0) {
      this.steps.splice(0, from);
      this.at -= from;
    }
  }

  private settle(): void {
    if (!this.picture.layers[this.active]) this.step.active = this.picture.root.at(-1) ?? "";
    if (!this.layer?.mask) this.target = this.layer?.kind === "pixels" ? "pixels" : "mask";
    this.reader.keep(this.shown);
  }

  private try(picture: Picture | null): void {
    const before = this.shown;
    this.trying = picture;
    this.tell(before, this.shown);
  }

  goTo(index: number): void {
    if (this.busy || index < 0 || index >= this.steps.length || index === this.at) return;
    const before = this.shown;
    this.trying = null;
    this.at = index;
    this.settle();
    this.tell(before, this.shown);
  }
  undo(): void {
    if (this.stroke) this.strokeCancel();
    else if (this.moving) this.placeEnd(false);
    else this.goTo(this.at - 1);
  }
  redo(): void {
    this.goTo(this.at + 1);
  }

  // ── reading ────────────────────────────────────────────────────────────────
  render(rect: Rect, level: number): Uint8ClampedArray {
    return renderCpu(this.shown, this.reader, rect, level);
  }
  /** One full-size tile, of everything or of the layer in hand alone. */
  private tiles(all: boolean): ReadTile {
    const l = this.layer;
    return (tx, ty) => this.readArea(tileRect(tx, ty), all || l?.kind !== "pixels");
  }
  private readArea(area: Rect, all: boolean): Uint8ClampedArray {
    const l = this.layer;
    if (all || l?.kind !== "pixels") return this.render(area, 0);
    return readRect(l.surface, shift(area, -l.x, -l.y));
  }
  colourAt(x: number, y: number): number[] {
    const at = { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 };
    return [...this.render(at, 0)];
  }

  // ── layers ─────────────────────────────────────────────────────────────────
  choose(id: string, target?: Target): void {
    if (this.busy || !this.picture.layers[id]) return;
    this.step.active = id;
    this.target = target ?? "pixels";
    this.settle();
  }
  private above(): string | null {
    return this.active || null;
  }
  addLayer(name = "Layer"): void {
    const layer = pixelLayer(this.free(name));
    this.commit("New layer", insertLayer(this.picture, layer, this.above()), { active: layer.id });
  }
  private free(name: string): string {
    const taken = new Set(Object.values(this.picture.layers).map((l) => l.name));
    for (let i = 1; ; i++) if (!taken.has(`${name} ${i}`)) return `${name} ${i}`;
  }
  addPixels(name: string, surface: Surface, x = 0, y = 0): void {
    const layer = pixelLayer(name.slice(0, 120) || "Picture", surface, x, y);
    this.commit("Place picture", insertLayer(this.picture, layer, this.above()), {
      active: layer.id,
    });
  }
  /** A picture that keeps its own size and layers, wherever it is put. */
  addNested(name: string, inner: Picture, x: number, y: number): void {
    const layer = nestedIn(
      pixelLayer(name.slice(0, 120) || "Picture"),
      inner,
      inner.root.at(-1) ?? "",
      moved(STAYS, x, y),
      this.reader.space,
    );
    this.commit("Place picture", insertLayer(this.picture, layer, this.above()), {
      active: layer.id,
    });
  }
  /** Puts a layer, or a group with all in it, into a picture of its own. */
  nest(id: string): void {
    const p = this.picture;
    const l = p.layers[id];
    if (!l || l.kind === "adjust") throw new Refusal("Choose a picture layer or a group.");
    if (depthOf(p) >= NESTED_DEEP) throw new Refusal(`Pictures nest up to ${NESTED_DEEP} deep.`);
    const ids = within(p, id);
    const box = filled(p, ids);
    if (!box) throw new Refusal("This layer is empty.");
    // Effects and soft edges reach past the pixels.
    const size = { scale: 1, fullWidth: p.width, fullHeight: p.height };
    const pad = Math.max(
      0,
      ...ids.map((one) => {
        const c = p.layers[one];
        return c?.kind === "pixels" ? c.filters.reduce((sum, f) => sum + reach(f, size), 0) : 0;
      }),
    );
    const { x, y, width, height } = pad ? grow(box, pad) : box;
    checkSize(width, height);
    const layers: Record<string, Layer> = {};
    for (const one of ids) {
      const c = p.layers[one] as Layer;
      layers[one] = {
        ...c,
        ...(c.kind === "pixels" && { x: c.x - x, y: c.y - y }),
        ...(c.mask && { mask: { ...c.mask, x: c.mask.x - x, y: c.mask.y - y } }),
        // How it lies on the others stays outside.
        ...(one === id && { visible: true, opacity: 1, blend: "normal", clipped: false }),
      } as Layer;
    }
    const inner: Picture = { width, height, layers, root: [id], selection: null };
    const outer: PixelLayer = {
      ...nestedIn(pixelLayer(l.name), inner, id, moved(STAYS, x, y), this.reader.space),
      visible: l.visible,
      opacity: l.opacity,
      clipped: l.clipped,
      blend: l.blend === "pass-through" ? "normal" : l.blend,
    };
    this.commit("Nest", removeLayer(insertLayer(p, outer, id), id), { active: outer.id });
  }
  /** The picture inside a layer, to be opened by itself. */
  nested(id: string): { picture: Picture; active: string } | null {
    const s = sourceOf(this.picture.layers[id]);
    return s?.kind === "picture" ? { picture: s.picture, active: s.active } : null;
  }
  setNested(id: string, inner: Picture, active: string): void {
    const l = this.picture.layers[id] as PixelLayer | undefined;
    const s = sourceOf(l);
    if (!l || s?.kind !== "picture") return;
    const { selection: _, ...rest } = inner;
    const made = nestedIn(
      l,
      { ...rest, selection: null },
      active,
      wholeMatrix(l, s),
      this.reader.space,
    );
    this.commit("Edit contents", withLayer(this.picture, made));
  }

  // ── words ──────────────────────────────────────────────────────────────────
  /**
   * Words, drawn by whoever has the fonts. `matrix` goes from the text to the picture. Without `id`
   * they become a new layer.
   */
  setText(id: string | null, text: TextSpec, drawn: DrawnText, key?: string): void {
    const spec = TextSpecSchema.parse(text);
    const now = id ? (this.picture.layers[id] as PixelLayer | undefined) : undefined;
    const was = sourceOf(now);
    const surface = fromPixels(drawn.data, drawn.at, 4);
    const source: LayerSource = { kind: "text", text: spec, matrix: drawn.matrix, drawn: surface };
    if (!now || was?.kind !== "text") {
      if (id) return;
      const layer = { ...pixelLayer(textName(spec), surface), source };
      this.commit("Text", insertLayer(this.picture, layer, this.above()), {
        active: layer.id,
        key,
      });
      return;
    }
    const name = now.name === textName(was.text) ? textName(spec) : now.name;
    this.commit("Text", withLayer(this.picture, { ...now, name, surface, x: 0, y: 0, source }), {
      key,
    });
  }
  /** Words drawn anew after they were stretched: the same step, only sharper. */
  sharpenText(id: string, drawn: DrawnText): void {
    if (this.busy) return;
    const l = this.picture.layers[id] as PixelLayer | undefined;
    const s = sourceOf(l);
    if (!l || s?.kind !== "text" || !s.rough) return;
    const surface = fromPixels(drawn.data, drawn.at, 4);
    const source: LayerSource = {
      kind: "text",
      text: s.text,
      matrix: drawn.matrix,
      drawn: surface,
    };
    const before = this.shown;
    this.step.picture = withLayer(this.picture, { ...l, surface, x: 0, y: 0, source });
    this.settle();
    this.tell(before, this.shown);
  }
  addAdjust(adjust: Adjust): void {
    const layer: AdjustLayer = {
      ...adjustLayer(ADJUST_NAMES[adjust.type], adjust),
      mask: { surface: this.picture.selection ?? blank(1, 255), x: 0, y: 0, on: true },
    };
    this.commit(ADJUST_NAMES[adjust.type], insertLayer(this.picture, layer, this.above()), {
      active: layer.id,
    });
  }
  setAdjust(id: string, adjust: Adjust, key?: string): void {
    const l = this.picture.layers[id];
    if (l?.kind !== "adjust") return;
    this.commit(
      ADJUST_NAMES[adjust.type],
      patchLayer(this.picture, id, { adjust } as Partial<Layer>),
      { key },
    );
  }
  setFilters(id: string, filters: Filter[], label = "Filter", key?: string): void {
    const l = this.picture.layers[id];
    if (l?.kind !== "pixels") throw new Refusal("Filters need a picture layer.");
    this.commit(label, patchLayer(this.picture, id, { filters } as Partial<Layer>), { key });
  }
  /** Makes the filters part of the pixels. */
  applyFilters(id: string): void {
    const l = this.picture.layers[id];
    if (l?.kind !== "pixels" || !l.filters.some((f) => f.on)) return;
    const px = this.bakeRects((rect) => {
      if (!isFine(l.surface)) return this.reader.pixels(l, 0, rect);
      return Uint16Array.from(this.reader.floats(l, 0, rect), (v) =>
        Math.max(0, Math.min(65535, v * 65535 + 0.5)),
      );
    });
    this.commit(
      "Apply filters",
      patchLayer(this.picture, id, {
        surface: px,
        x: 0,
        y: 0,
        filters: [],
        // Effects follow the mask, so it is in the pixels now.
        ...(masksItself(l) && { mask: null }),
      } as Partial<Layer>),
    );
  }
  /** All layers in one, with 16 bits where a layer has them. */
  private joined(p: Picture, reader: LayerReader) {
    return (r: Rect) => (hasFine(p) ? renderFine(p, reader, r) : renderCpu(p, reader, r, 0));
  }
  renderFine(rect: Rect): Uint16Array {
    return renderFine(this.shown, this.reader, rect);
  }
  /** The frame, tile by tile, as a new surface. */
  private bakeRects(
    read: (rect: Rect) => Uint8ClampedArray | Uint16Array,
    area = this.frame,
  ): Surface {
    let out: Surface = blank(4);
    const tiles = copyTiles(out);
    const side = 1024;
    for (let y = 0; y < area.height; y += side) {
      for (let x = 0; x < area.width; x += side) {
        const rect = {
          x: area.x + x,
          y: area.y + y,
          width: Math.min(side, area.width - x),
          height: Math.min(side, area.height - y),
        };
        const px = read(rect);
        const made = px instanceof Uint16Array ? fromPixels16(px, rect) : fromPixels(px, rect, 4);
        for (const [key, tile] of made.tiles) tiles.set(key, tile);
      }
      this.onProgress(Math.min(1, (y + side) / area.height));
    }
    out = { channels: 4, fill: 0, tiles };
    return out;
  }
  setLayer(id: string, patch: LayerPatch, label: string, key?: string): void {
    const l = this.picture.layers[id];
    if (!l || (patch.blend === "pass-through" && l.kind !== "group")) return;
    this.commit(label, patchLayer(this.picture, id, patch as Partial<Layer>), { key });
  }
  removeLayers(ids: readonly string[]): void {
    let p = this.picture;
    const list = siblings(p, ids[0] ?? "");
    const below = list[list.indexOf(ids[0] as string) - 1];
    for (const id of ids) p = removeLayer(p, id);
    if (p.root.length === 0) {
      const layer = pixelLayer("Layer 1");
      p = insertLayer(p, layer);
    }
    this.commit("Delete layer", p, {
      active: below && p.layers[below] ? below : (p.root.at(-1) as string),
    });
  }
  duplicate(id: string): void {
    const { picture, id: made } = duplicateLayer(this.picture, id);
    this.commit("Duplicate layer", picture, { active: made });
  }
  move(id: string, into: string | null, at: number): void {
    const p = moveLayer(this.picture, id, into, at);
    if (p !== this.picture) this.commit("Move layer", p);
  }
  group(ids: readonly string[]): void {
    const made = groupLayers(this.picture, ids, this.free("Group"));
    if (made) this.commit("Group layers", made.picture, { active: made.id });
  }
  /** Another picture altogether, as one step. */
  replace(label: string, picture: Picture, active: string): void {
    this.commit(label, picture, { active });
  }
  addGroup(): void {
    const g = groupLayer(this.free("Group"));
    this.commit("New group", insertLayer(this.picture, g, this.above()), { active: g.id });
  }
  ungroup(id: string): void {
    const g = this.picture.layers[id];
    if (g?.kind !== "group") return;
    this.commit("Ungroup", ungroupLayer(this.picture, id), {
      active: g.children.at(-1) ?? this.active,
    });
  }
  /** Joins a layer with the one below it into plain pixels. */
  mergeDown(id: string): void {
    const p = this.picture;
    const list = siblings(p, id);
    const below = p.layers[list[list.indexOf(id) - 1] ?? ""];
    const layer = p.layers[id];
    if (!layer || !below) throw new Refusal("There is no layer below to merge with.");
    if (below.kind === "adjust") throw new Refusal("The layer below has no pixels to merge into.");
    const alone: Picture = {
      ...p,
      root: [below.id, id],
      layers: {
        ...p.layers,
        [below.id]: { ...below, blend: "normal", clipped: false, visible: true } as Layer,
      },
    };
    const surface = this.bakeRects(this.joined(alone, this.reader));
    const merged: PixelLayer = {
      ...pixelLayer(below.name, surface),
      blend: below.blend === "pass-through" ? "normal" : below.blend,
      clipped: below.clipped,
    };
    let out = insertLayer(p, merged, id);
    out = removeLayer(removeLayer(out, id), below.id);
    this.commit("Merge down", out, { active: merged.id });
  }
  flatten(): void {
    const surface = this.bakeRects(this.joined(this.shown, this.reader));
    const layer = pixelLayer("Picture", surface);
    this.commit(
      "Flatten",
      { ...this.picture, layers: { [layer.id]: layer }, root: [layer.id] },
      { active: layer.id },
    );
  }
  /** The selected part of the layer (or of everything seen) as a new layer. */
  layerFromSelection(all = false): void {
    const { selection } = this.picture;
    const l = this.layer;
    if (!all && (!selection || l?.kind !== "pixels")) {
      this.duplicate(this.active);
      return;
    }
    const surface = this.bakeRects((r) => {
      const px = this.readArea(r, all);
      if (selection) {
        const s = readRect(selection, r);
        for (let i = 0; i < s.length; i++)
          px[i * 4 + 3] = ((px[i * 4 + 3] as number) * (s[i] as number)) / 255;
      }
      return px;
    });
    if (!surface.tiles.size) throw new Refusal("Nothing is selected on this layer.");
    const layer = pixelLayer(this.free("Layer"), surface);
    this.commit("Layer from selection", insertLayer(this.picture, layer, this.above()), {
      active: layer.id,
    });
  }

  // ── masks ──────────────────────────────────────────────────────────────────
  addMask(from: "show" | "hide" | "selection"): void {
    const l = this.layer;
    if (!l) return;
    const surface =
      from === "selection" && this.picture.selection
        ? this.picture.selection
        : blank(1, from === "hide" ? 0 : 255);
    this.commit(
      "Add mask",
      patchLayer(this.picture, l.id, { mask: { surface, x: 0, y: 0, on: true } }),
    );
    this.target = "mask";
  }
  removeMask(apply: boolean): void {
    const l = this.layer;
    if (!l?.mask) return;
    let p = patchLayer(this.picture, l.id, { mask: null });
    if (apply && l.kind === "pixels") {
      const m = l.mask;
      const surface = this.bakeRects((r) => {
        const px = readRect(l.surface, shift(r, -l.x, -l.y));
        const s = readRect(m.surface, shift(r, -m.x, -m.y));
        for (let i = 0; i < s.length; i++)
          px[i * 4 + 3] = ((px[i * 4 + 3] as number) * (s[i] as number)) / 255;
        return px;
      });
      p = patchLayer(p, l.id, { surface, x: 0, y: 0 } as Partial<Layer>);
    }
    this.commit(apply ? "Apply mask" : "Delete mask", p);
    this.target = "pixels";
  }
  setMask(change: "on" | "off" | "invert"): void {
    const l = this.layer;
    if (!l?.mask) return;
    const mask: Mask =
      change === "invert"
        ? { surface: invert(this.maskSelection(l.mask), this.frame), x: 0, y: 0, on: l.mask.on }
        : { ...l.mask, on: change === "on" };
    this.commit(
      change === "invert" ? "Invert mask" : "Switch mask",
      patchLayer(this.picture, l.id, { mask }),
    );
  }
  private maskSelection(m: Mask): Surface {
    if (!m.x && !m.y && !m.surface.fill) return m.surface;
    const f = this.frame;
    return fromPixels(readRect(m.surface, shift(f, -m.x, -m.y)), f, 1);
  }

  // ── selections ─────────────────────────────────────────────────────────────
  private setSelection(s: Surface | null, label: string, key?: string): void {
    const selection = s?.tiles.size ? s : null;
    this.commit(label, { ...this.picture, selection }, { key });
  }
  private selectWith(made: Surface, o: SelectOptions, label: string): void {
    const soft = o.feather ? feather(made, this.frame, o.feather) : made;
    this.setSelection(combine(this.picture.selection, soft, o.how), label);
  }
  selectShape(shape: "rectangle" | "ellipse", rect: Rect, o: SelectOptions): void {
    const make = shape === "rectangle" ? rectangle : ellipse;
    this.selectWith(make(rect, this.frame), o, "Select");
  }
  selectPath(points: readonly Point[], o: SelectOptions): void {
    this.selectWith(polygon(points, this.frame), o, "Lasso");
  }
  selectAll(): void {
    this.setSelection(everything(this.frame), "Select all");
  }
  selectNone(): void {
    if (this.picture.selection) this.setSelection(null, "Select nothing");
  }
  selectInverse(): void {
    this.setSelection(invert(this.picture.selection ?? blank(1), this.frame), "Invert selection");
  }
  wand(
    at: Point,
    o: SelectOptions & { tolerance: number; contiguous: boolean; all: boolean },
  ): void {
    if (!this.contains(at)) return;
    this.selectWith(
      wand(this.tiles(o.all), this.frame, at, o.tolerance, o.contiguous),
      o,
      "Magic wand",
    );
  }
  private contains(p: Point): boolean {
    return p.x >= 0 && p.y >= 0 && p.x < this.shown.width && p.y < this.shown.height;
  }
  selectColours(
    colours: [number, number, number][],
    tolerance: number,
    o: SelectOptions & { all: boolean },
  ): void {
    this.selectWith(
      colourRange(this.tiles(o.all), this.frame, colours, tolerance),
      o,
      "Colour range",
    );
  }
  /** With a selection there, only looks inside it. */
  selectSubject(): void {
    const { width, height } = this.frame;
    let level = 0;
    while (Math.max(width, height) / 2 ** level > 280) level++;
    const k = 2 ** level;
    const small = { x: 0, y: 0, width: Math.ceil(width / k), height: Math.ceil(height / k) };
    const { selection } = this.picture;
    const near = selection
      ? Uint8Array.from(this.reader.mips.read("selection", selection, 0, 0, level, small), (v) =>
          v > 64 ? 1 : 0,
        )
      : undefined;
    const found = findSubject(this.render(small, level), small.width, small.height, near);
    if (!found.some(Boolean))
      throw new Refusal("No clear subject was found. Draw around it first, then try again.");
    // Enlarged softly, then drawn to the edges of the full-size picture.
    const surface = this.maskRects((r) => {
      const out = new Uint8ClampedArray(r.width * r.height);
      for (let y = 0; y < r.height; y++) {
        const sy = Math.max(0, Math.min(small.height - 1, (r.y + y + 0.5) / k - 0.5));
        const y0 = Math.floor(sy);
        const y1 = Math.min(small.height - 1, y0 + 1);
        for (let x = 0; x < r.width; x++) {
          const sx = Math.max(0, Math.min(small.width - 1, (r.x + x + 0.5) / k - 0.5));
          const x0 = Math.floor(sx);
          const x1 = Math.min(small.width - 1, x0 + 1);
          const v = (px: number, py: number) => found[py * small.width + px] as number;
          const top = v(x0, y0) + (v(x1, y0) - v(x0, y0)) * (sx - x0);
          const low = v(x0, y1) + (v(x1, y1) - v(x0, y1)) * (sx - x0);
          out[y * r.width + x] = top + (low - top) * (sy - y0);
        }
      }
      return out;
    });
    const edge = refine(surface, this.frame, (r) => this.render(r, 0), {
      radius: Math.max(2, k * 1.2),
      smooth: 0,
      feather: 0,
      contrast: 0.3,
      shift: 0,
    });
    this.setSelection(edge, "Select subject");
  }
  private maskRects(read: (rect: Rect) => Uint8ClampedArray): Surface {
    const tiles = new Map<number, Uint8ClampedArray>();
    const f = this.frame;
    for (let y = 0; y < f.height; y += 1024) {
      for (let x = 0; x < f.width; x += 1024) {
        const r = {
          x,
          y,
          width: Math.min(1024, f.width - x),
          height: Math.min(1024, f.height - y),
        };
        for (const [key, tile] of fromPixels(read(r), r, 1).tiles) tiles.set(key, tile);
      }
    }
    return { channels: 1, fill: 0, tiles };
  }
  changeSelection(how: "grow" | "shrink" | "feather" | "smooth", by: number): void {
    const { selection } = this.picture;
    if (!selection) throw new Refusal("Select something first.");
    const f = this.frame;
    const made =
      how === "feather"
        ? feather(selection, f, by)
        : how === "smooth"
          ? smooth(selection, f, by)
          : expand(selection, f, how === "grow" ? by : -by);
    this.setSelection(
      made,
      { grow: "Grow", shrink: "Shrink", feather: "Feather", smooth: "Smooth" }[how],
    );
  }
  /** Tried out from the same start until the key changes. */
  private refining: { key: string; from: Surface } | null = null;
  refineSelection(o: Refine, key: string): void {
    const { selection } = this.picture;
    if (this.refining?.key !== key) this.refining = selection ? { key, from: selection } : null;
    if (!this.refining) throw new Refusal("Select something first.");
    const made = refine(this.refining.from, this.frame, (r) => this.render(r, 0), o);
    this.setSelection(made, "Refine edge", key);
  }
  selectLayer(id: string, from: Target, o: SelectOptions): void {
    const l = this.picture.layers[id];
    if (from === "mask" && l?.mask)
      this.selectWith(cropTo(this.maskSelection(l.mask), this.frame), o, "Select from mask");
    else if (l?.kind === "pixels")
      this.selectWith(fromAlpha(l.surface, l.x, l.y, this.frame), o, "Select layer");
  }
  /** Follows edges between two points; for the magnetic lasso. */
  trace(from: Point, to: Point, level: number): Point[] {
    const k = 2 ** level;
    const pad = 24;
    const x = Math.floor(Math.min(from.x, to.x) / k) - pad;
    const y = Math.floor(Math.min(from.y, to.y) / k) - pad;
    const area = {
      x,
      y,
      width: Math.min(700, Math.ceil(Math.max(from.x, to.x) / k) + pad - x),
      height: Math.min(700, Math.ceil(Math.max(from.y, to.y) / k) + pad - y),
    };
    const local = (p: Point) => ({ x: p.x / k - x, y: p.y / k - y });
    return wire(this.render(area, level), area.width, area.height, local(from), local(to)).map(
      (p) => ({
        x: (p.x + x) * k,
        y: (p.y + y) * k,
      }),
    );
  }

  // ── painting ───────────────────────────────────────────────────────────────
  /** The surface a tool works on, or why it cannot. */
  private canvas(needsColour = false): {
    layer: Layer;
    target: Target;
    surface: Surface;
    x: number;
    y: number;
  } {
    const l = this.layer;
    if (!l) throw new Refusal("Choose a layer first.");
    if (!l.visible) throw new Refusal("This layer is hidden. Show it to work on it.");
    if (this.target === "mask" && l.mask) {
      if (needsColour) throw new Refusal("This tool works on pictures, not on masks.");
      return { layer: l, target: "mask", surface: l.mask.surface, x: l.mask.x, y: l.mask.y };
    }
    if (l.kind !== "pixels") throw new Refusal("Choose a picture layer, or add a new one.");
    return { layer: l, target: "pixels", surface: l.surface, x: l.x, y: l.y };
  }
  private withSurface(p: Picture, id: string, target: Target, surface: Surface): Picture {
    const l = p.layers[id] as Layer;
    return target === "mask"
      ? patchLayer(p, id, { mask: { ...(l.mask as Mask), surface } })
      : patchLayer(p, id, { surface } as Partial<Layer>);
  }
  strokeStart(
    brush: Brush,
    tool:
      | Exclude<StrokeTool, { kind: "clone" | "heal" | "spot" }>
      | { kind: "clone" | "heal"; dx: number; dy: number }
      | { kind: "spot" },
    o: { label: string; all?: boolean; lockAlpha?: boolean; seed?: number },
  ): void {
    if (this.busy) return;
    const c = this.canvas(!["paint", "erase"].includes(tool.kind));
    const base = this.picture;
    const l = c.layer as PixelLayer;
    // Sources are read from the picture as it was before the stroke.
    const read = (area: Rect) =>
      o.all ? renderCpu(base, this.reader, area, 0) : readRect(l.surface, shift(area, -l.x, -l.y));
    const full =
      "exposure" in tool || "strength" in tool ? tool : ({ ...tool, read } as StrokeTool);
    const stroke = new Stroke({
      surface: c.surface,
      x: c.x,
      y: c.y,
      brush,
      tool: full,
      within: this.frame,
      selection: base.selection,
      ...(o.lockAlpha && { lockAlpha: true }),
      ...(o.seed !== undefined && { seed: o.seed }),
    });
    this.stroke = { stroke, id: c.layer.id, target: c.target, label: o.label };
    this.trying = this.withSurface(base, c.layer.id, c.target, stroke.live);
  }
  strokeMove(samples: readonly Sample[]): void {
    const s = this.stroke;
    if (!s) return;
    const area = s.stroke.add(samples);
    if (isEmpty(area)) return;
    const l = this.shown.layers[s.id];
    let pad = 0;
    if (l?.kind === "pixels" && l.filters.length) {
      this.reader.stale(s.id);
      const size = { scale: 1, fullWidth: this.frame.width, fullHeight: this.frame.height };
      pad = l.filters.reduce((sum, f) => sum + reach(f, size), 0);
    }
    this.onDirty([grow(area, pad)]);
  }
  strokeEnd(): void {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    const { surface, area } = s.stroke.finish();
    this.reader.stale(s.id);
    if (isEmpty(area)) {
      this.try(null);
      return;
    }
    // The last pixels may differ from what was shown (healing), and tiles were written in place.
    this.commit(s.label, this.withSurface(this.picture, s.id, s.target, surface));
    this.onDirty([area]);
  }
  strokeCancel(): void {
    if (!this.stroke) return;
    this.stroke = null;
    this.try(null);
    this.onDirty(null);
  }

  private fillWith(
    label: string,
    make: (rect: Rect) => Float32Array,
    area: Surface | null,
    o: FillOptions,
  ): void {
    const c = this.canvas();
    const surface = cover(
      {
        surface: c.surface,
        x: c.x,
        y: c.y,
        within: this.frame,
        area,
        mode: o.mode ?? "normal",
        opacity: o.opacity ?? 1,
        ...(o.lockAlpha && { lockAlpha: true }),
      },
      make,
    );
    this.commit(label, this.withSurface(this.picture, c.layer.id, c.target, surface), {
      key: o.key,
    });
  }
  fill(color: string, o: FillOptions = {}): void {
    this.fillWith("Fill", flat(color), this.picture.selection, o);
  }
  gradient(
    shape: GradientShape,
    from: Point,
    to: Point,
    stops: readonly GradientStop[],
    o: FillOptions = {},
  ): void {
    this.fillWith("Gradient", gradient(shape, from, to, stops), this.picture.selection, o);
  }
  bucket(
    at: Point,
    color: string,
    o: FillOptions & { tolerance: number; contiguous: boolean; all: boolean },
  ): void {
    if (!this.contains(at)) return;
    let area = wand(this.tiles(o.all), this.frame, at, o.tolerance, o.contiguous);
    if (this.picture.selection) area = combine(this.picture.selection, area, "intersect");
    this.fillWith("Bucket fill", flat(color), area, o);
  }
  clear(): void {
    const c = this.canvas();
    const surface = erase({
      surface: c.surface,
      x: c.x,
      y: c.y,
      within: this.frame,
      area: this.picture.selection,
      opacity: 1,
    });
    this.commit("Clear", this.withSurface(this.picture, c.layer.id, c.target, surface));
  }
  /** Replaces the selected part with what its surroundings suggest. */
  contentFill(all = false): void {
    const { selection } = this.picture;
    if (!selection) throw new Refusal("Select what should disappear first.");
    const c = this.canvas(true);
    const area = intersect(contentBounds(selection), this.frame);
    if (area.width * area.height > 40_000_000)
      throw new Refusal("The selection is too large to fill.");
    const soft = readRect(selection, area);
    const hole = Uint8Array.from(soft, (v) => (v > 4 ? 1 : 0));
    const made = contentFill((r) => this.readArea(r, all), hole, area, this.frame);
    const surface = cover(
      {
        surface: c.surface,
        x: c.x,
        y: c.y,
        within: area,
        area: selection,
        mode: "normal",
        opacity: 1,
      },
      (r) => {
        const out = new Float32Array(r.width * r.height * 4);
        for (let y = 0; y < r.height; y++) {
          for (let x = 0; x < r.width * 4; x++) {
            out[y * r.width * 4 + x] =
              (made[((r.y - area.y + y) * area.width + r.x - area.x) * 4 + x] as number) / 255;
          }
        }
        return out;
      },
    );
    this.commit("Content fill", this.withSurface(this.picture, c.layer.id, c.target, surface));
  }
  redEye(at: Point, radius: number, darken: number): void {
    const c = this.canvas(true);
    const surface = redEye(
      {
        surface: c.surface,
        x: c.x,
        y: c.y,
        within: this.frame,
        area: this.picture.selection,
        opacity: 1,
      },
      at,
      radius,
      darken,
    );
    if (surface === c.surface || changed(surface, c.surface).length === 0) return;
    this.commit("Red eye", this.withSurface(this.picture, c.layer.id, c.target, surface));
  }

  // ── transforming ───────────────────────────────────────────────────────────
  /** What a transform of the chosen layer would move, or null. */
  extent(id = this.active): Rect | null {
    let out: Rect = { x: 0, y: 0, width: 0, height: 0 };
    for (const one of within(this.picture, id)) {
      const l = this.picture.layers[one];
      if (l?.kind === "pixels") out = union(out, shift(contentBounds(l.surface), l.x, l.y));
    }
    return isEmpty(out) ? null : out;
  }
  /** Starts a transform and says which rectangle it is about. With a selection only that part moves. */
  placeStart(label = "Transform"): Rect {
    if (this.moving) return this.extent() ?? this.frame;
    const base = this.picture;
    const l = this.layer;
    const { selection } = base;
    if (!l || l.kind === "adjust") throw new Refusal("Choose a picture layer or a group.");
    if (selection && l.kind === "pixels") {
      const cut = this.bakeRects((r) => {
        const px = readRect(l.surface, shift(r, -l.x, -l.y));
        const s = readRect(selection, r);
        for (let i = 0; i < s.length; i++)
          px[i * 4 + 3] = ((px[i * 4 + 3] as number) * (s[i] as number)) / 255;
        return px;
      });
      const box = contentBounds(cut);
      if (isEmpty(box)) throw new Refusal("Nothing is selected on this layer.");
      const rest = erase({
        surface: l.surface,
        x: l.x,
        y: l.y,
        within: this.frame,
        area: selection,
        opacity: 1,
      });
      const piece: PixelLayer = {
        ...l,
        id: layerId(),
        surface: cut,
        x: 0,
        y: 0,
        clipped: false,
        mask: null,
        opacity: 1,
        blend: "normal",
        filters: [],
      };
      const p = insertLayer(
        patchLayer(base, l.id, { surface: rest } as Partial<Layer>),
        piece,
        l.id,
      );
      this.moving = {
        base: { ...p, selection: null },
        ids: [piece.id],
        cut: piece.id,
        into: l.id,
        label,
      };
      this.try(this.moving.base);
      return box;
    }
    const box = this.extent();
    if (!box) throw new Refusal("This layer is empty.");
    const ids = within(base, l.id).filter((id) => base.layers[id]?.kind === "pixels");
    this.moving = { base, ids, cut: null, into: l.id, label };
    return box;
  }
  place(placing: Placing): void {
    const m = this.moving;
    if (!m) return;
    let p = m.base;
    for (const id of m.ids) p = patchLayer(p, id, { placing } as Partial<Layer>);
    this.try(p);
    this.onDirty(null);
  }
  placeEnd(keep: boolean): void {
    const m = this.moving;
    if (!m) return;
    const placing = (this.shown.layers[m.ids[0] as string] as PixelLayer | undefined)?.placing;
    this.moving = null;
    if (!keep || !placing) {
      this.try(null);
      return;
    }
    let p = m.base;
    for (const id of m.ids) p = this.settled(p, id, placing);
    if (m.cut) {
      const rest = p.layers[m.into] as PixelLayer;
      const piece = p.layers[m.cut] as PixelLayer;
      const pair: Picture = {
        ...p,
        root: [rest.id, piece.id],
        layers: {
          [rest.id]: {
            ...rest,
            mask: null,
            opacity: 1,
            blend: "normal",
            clipped: false,
            filters: [],
            visible: true,
          },
          [piece.id]: piece,
        },
      };
      const reader = new LayerReader(() => pair, this.reader.space);
      const surface = this.bakeRects(this.joined(pair, reader));
      p = patchLayer(removeLayer(p, piece.id), rest.id, { surface, x: 0, y: 0 } as Partial<Layer>);
    }
    this.commit(m.label, p);
    this.onDirty(null);
  }
  /** A layer with its transform worked out; moves by whole pixels cost nothing. */
  private settled(p: Picture, id: string, placing: Placing): Picture {
    const { placing: _, ...l } = p.layers[id] as PixelLayer;
    const move = plainMove(placing);
    if (move) {
      const mask = l.mask && { ...l.mask, x: l.mask.x + move.x, y: l.mask.y + move.y };
      return {
        ...p,
        layers: { ...p.layers, [id]: { ...l, x: l.x + move.x, y: l.y + move.y, mask } },
      };
    }
    const { mips } = this.reader;
    const source = sourceOf(l);
    const by = source && matrixOfPlacing(placing);
    const matrix = by && after(by, wholeMatrix(l, source));
    let pixels: Pick<PixelLayer, "surface" | "x" | "y" | "source">;
    if (source?.kind === "picture" && matrix) {
      // Always from the picture itself, so it can get small and large again.
      pixels = nestedIn(l, source.picture, source.active, matrix, this.reader.space);
    } else {
      const surface = bake(
        (at, area) => mips.read(id, l.surface, l.x, l.y, at, area),
        l.surface,
        placing,
        (done, all) => this.onProgress(done / all),
      );
      pixels = { surface, x: 0, y: 0 };
      if (source?.kind === "text" && matrix)
        pixels.source = { ...source, matrix, drawn: surface, rough: true };
    }
    const { source: _source, ...rest } = l;
    const m = l.mask;
    const mask =
      m && m.surface.tiles.size
        ? {
            ...m,
            x: 0,
            y: 0,
            surface: bake(
              (at, area) => mips.read(`${id}/mask`, m.surface, m.x, m.y, at, area),
              m.surface,
              placing,
            ),
          }
        : m;
    return { ...p, layers: { ...p.layers, [id]: { ...rest, ...pixels, mask } } };
  }
  nudge(dx: number, dy: number, key?: string): void {
    if (this.busy) return;
    const l = this.layer;
    if (!l) return;
    if (this.picture.selection && l.kind === "pixels") {
      const box = this.placeStart("Move");
      this.place({ kind: "corners", from: box, points: cornersOf(shift(box, dx, dy)) });
      this.placeEnd(true);
      return;
    }
    let p = this.picture;
    for (const id of within(p, l.id)) {
      const one = p.layers[id] as Layer;
      p = patchLayer(p, id, {
        ...(one.kind === "pixels" && { x: one.x + dx, y: one.y + dy }),
        ...(one.mask && { mask: { ...one.mask, x: one.mask.x + dx, y: one.mask.y + dy } }),
      } as Partial<Layer>);
    }
    this.commit("Move", p, { key });
  }

  // ── the whole picture ──────────────────────────────────────────────────────
  private everyLayer(change: (p: Picture, id: string) => Picture): Picture {
    let p = this.picture;
    for (const id of Object.keys(p.layers)) p = change(p, id);
    return p;
  }
  private resized(p: Picture, rect: Rect, drop: boolean): Picture {
    checkSize(rect.width, rect.height);
    const frame = { x: 0, y: 0, width: rect.width, height: rect.height };
    const layers: Record<string, Layer> = {};
    for (const [id, l] of Object.entries(p.layers)) {
      let next: Layer = l;
      if (l.kind === "pixels") {
        const x = l.x - rect.x;
        const y = l.y - rect.y;
        next =
          drop && !sourceOf(l) && !insideOf(shift(contentBounds(l.surface), x, y), frame)
            ? {
                ...l,
                surface: this.bakeRects((r) => readRect(l.surface, shift(r, -x, -y)), frame),
                x: 0,
                y: 0,
              }
            : { ...l, x, y };
      }
      if (l.mask)
        next = { ...next, mask: { ...l.mask, x: l.mask.x - rect.x, y: l.mask.y - rect.y } };
      layers[id] = next;
    }
    return { ...p, layers, width: rect.width, height: rect.height, selection: null };
  }
  /** Cuts to `rect` after turning the picture by `degrees` around the middle of it. */
  crop(rect: Rect, degrees = 0, drop = false): void {
    const r = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    };
    let p = this.picture;
    if (degrees) {
      const centre = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      p = this.everyLayer((q, id) =>
        this.turnLayer(q, id, (from) => turned(from, centre, degrees, 1)),
      );
    }
    this.commit(degrees ? "Crop and straighten" : "Crop", this.resized(p, r, drop));
  }
  private turnLayer(p: Picture, id: string, placing: (from: Rect) => Placing): Picture {
    const l = p.layers[id] as Layer;
    if (l.kind === "pixels") {
      const box = shift(contentBounds(l.surface), l.x, l.y);
      return isEmpty(box) ? p : this.settled(p, id, placing(box));
    }
    if (!l.mask?.surface.tiles.size) return p;
    const m = l.mask;
    const box = shift(contentBounds(m.surface), m.x, m.y);
    if (isEmpty(box)) return p;
    const read = (at: number, area: Rect) =>
      this.reader.mips.read(`${id}/mask`, m.surface, m.x, m.y, at, area);
    return patchLayer(p, id, {
      mask: { ...m, x: 0, y: 0, surface: bake(read, m.surface, placing(box)) },
    });
  }
  /** `anchor`: where the picture stays, 0 to 1 across and down. */
  canvasSize(width: number, height: number, anchor: Point): void {
    const p = this.picture;
    const rect = {
      x: -Math.round((width - p.width) * anchor.x),
      y: -Math.round((height - p.height) * anchor.y),
      width: Math.round(width),
      height: Math.round(height),
    };
    this.commit("Canvas size", this.resized(p, rect, false));
  }
  imageSize(width: number, height: number): void {
    checkSize(width, height);
    const { width: w, height: h } = this.picture;
    const sx = width / w;
    const sy = height / h;
    const p = this.everyLayer((q, id) =>
      this.turnLayer(q, id, (from) => turned(from, { x: 0, y: 0 }, 0, sx, sy)),
    );
    this.commit("Picture size", { ...p, width, height, selection: null });
  }
  /** Quarter turns and mirroring of everything. */
  turn(how: "left" | "right" | "half" | "across" | "down"): void {
    const { width: w, height: h } = this.picture;
    const quarter = how === "left" || how === "right";
    const to = ({ x, y }: Point): Point => {
      if (how === "right") return { x: h - y, y: x };
      if (how === "left") return { x: y, y: w - x };
      if (how === "half") return { x: w - x, y: h - y };
      return how === "across" ? { x: w - x, y } : { x, y: h - y };
    };
    const p = this.everyLayer((q, id) =>
      this.turnLayer(q, id, (from) => ({
        kind: "corners",
        from,
        points: cornersOf(from).map(to) as [Point, Point, Point, Point],
      })),
    );
    const label = {
      left: "Turn left",
      right: "Turn right",
      half: "Turn by half",
      across: "Mirror",
      down: "Turn over",
    };
    this.commit(label[how], {
      ...p,
      width: quarter ? h : w,
      height: quarter ? w : h,
      selection: null,
    });
  }

  /** A number that changes whenever the pixels of a layer or mask do; for small previews. */
  revision(id: string): string {
    const l = this.shown.layers[id];
    if (!l) return "";
    const s = l.kind === "pixels" ? l.surface : l.mask?.surface;
    let sum = 0;
    if (s) for (const key of s.tiles.keys()) sum = (sum * 31 + nameAt(s, key)) % 1e12;
    return `${s?.tiles.size ?? 0}:${sum}`;
  }
  parent(id: string): string | null {
    return parentOf(this.shown, id)?.id ?? null;
  }
}

/** Pixels of words, and where in the picture they lie. */
export interface DrawnText {
  data: Uint8ClampedArray;
  at: Rect;
  matrix: Matrix;
}
const textName = (t: TextSpec) => t.text.replace(/\s+/g, " ").trim().slice(0, 60) || "Text";
export const NESTED_DEEP = 5;
/** How many pictures lie in one another. */
export function depthOf(p: Picture): number {
  let deep = 0;
  for (const l of Object.values(p.layers)) {
    const s = sourceOf(l);
    if (s?.kind === "picture") deep = Math.max(deep, 1 + depthOf(s.picture));
  }
  return deep;
}

/** Whether any layer has more than 8 bits a channel. */
export const hasFine = (p: Picture): boolean =>
  Object.values(p.layers).some((l) => l.kind === "pixels" && isFine(l.surface));

export interface FillOptions {
  mode?: BlendMode;
  opacity?: number;
  lockAlpha?: boolean;
  key?: string;
}

export function checkSize(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_SIDE ||
    height > MAX_SIDE ||
    width * height > MAX_PIXELS
  ) {
    throw new Refusal(
      `A picture can be up to ${MAX_SIDE} pixels wide or high and 100 megapixels in all.`,
    );
  }
}

const insideOf = (a: Rect, b: Rect) =>
  isEmpty(a) ||
  (a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height);

/** The whole-pixel move a placing amounts to, if it is nothing else. */
function plainMove(p: Placing): Point | null {
  if (p.kind !== "corners") return null;
  const [first] = p.points;
  const x = first.x - p.from.x;
  const y = first.y - p.from.y;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  const same = cornersOf(shift(p.from, x, y)).every((c, i) => {
    const q = p.points[i] as Point;
    return Math.abs(q.x - c.x) < 1e-6 && Math.abs(q.y - c.y) < 1e-6;
  });
  return same ? { x, y } : null;
}

export { placedBounds };
