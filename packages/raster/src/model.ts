import { LAYER_BLEND_MODES, type LayerBlendMode } from "@rune/document";
import type { Adjust } from "./adjust.ts";
import type { Filter } from "./filters/index.ts";
import { inMemory } from "./shelf.ts";
import type { LayerSource } from "./source.ts";
import { blank, fineOf, type Surface } from "./surface.ts";
import type { Placing } from "./transform.ts";

/** The usual 27: those of compositions, dissolve, and the two that pick a whole colour. */
export type BlendMode = LayerBlendMode | "dissolve" | "darker-color" | "lighter-color";
export const BLEND_MODES: readonly BlendMode[] = [
  ...LAYER_BLEND_MODES,
  "dissolve",
  "darker-color",
  "lighter-color",
];

export interface Mask {
  surface: Surface;
  x: number;
  y: number;
  /** Switched off, it is kept but hides nothing. */
  on: boolean;
}

interface Base {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  /** Shown only where the layer below it is. */
  clipped: boolean;
  mask: Mask | null;
}
export interface PixelLayer extends Base {
  kind: "pixels";
  blend: BlendMode;
  surface: Surface;
  /** Where the surface's origin lies in the picture, in whole pixels. */
  x: number;
  y: number;
  /** Applied in order whenever the layer is drawn; the pixels stay as they are. */
  filters: Filter[];
  /** A transform being tried out. Drawn quickly now, worked out properly when it is accepted. */
  placing?: Placing;
  /** What the pixels are made from: source.ts. */
  source?: LayerSource;
}
export interface AdjustLayer extends Base {
  kind: "adjust";
  blend: BlendMode;
  adjust: Adjust;
}
export interface GroupLayer extends Base {
  kind: "group";
  /** Pass through: the layers inside act on what lies below the group. */
  blend: BlendMode | "pass-through";
  /** From the bottom up. */
  children: string[];
}
export type Layer = PixelLayer | AdjustLayer | GroupLayer;

/** A picture. Never changed in place; every edit makes a new one that shares what stayed the same. */
export interface Picture {
  width: number;
  height: number;
  layers: Readonly<Record<string, Layer>>;
  /** From the bottom up. */
  root: readonly string[];
  /** How much each pixel is selected; null means nothing is, so tools act everywhere. */
  selection: Surface | null;
}

let made = 0;
/** Ids only have to be unique within one picture. */
export const layerId = () => `l${Date.now().toString(36)}${(++made).toString(36)}`;

const base = (name: string): Omit<Base, "id"> & { id: string } => ({
  id: layerId(),
  name,
  visible: true,
  opacity: 1,
  clipped: false,
  mask: null,
});

export const pixelLayer = (
  name: string,
  surface: Surface = blank(4),
  x = 0,
  y = 0,
): PixelLayer => ({
  ...base(name),
  kind: "pixels",
  blend: "normal",
  surface,
  x,
  y,
  filters: [],
});
export const adjustLayer = (name: string, adjust: Adjust): AdjustLayer => ({
  ...base(name),
  kind: "adjust",
  blend: "normal",
  adjust,
});
export const groupLayer = (name: string, children: string[] = []): GroupLayer => ({
  ...base(name),
  kind: "group",
  blend: "pass-through",
  children,
});

export const picture = (width: number, height: number, layers: Layer[] = []): Picture => ({
  width,
  height,
  layers: Object.fromEntries(layers.map((l) => [l.id, l])),
  root: layers.map((l) => l.id),
  selection: null,
});

// ── the tree ─────────────────────────────────────────────────────────────────
export function parentOf(p: Picture, id: string): GroupLayer | null {
  for (const l of Object.values(p.layers)) {
    if (l.kind === "group" && l.children.includes(id)) return l;
  }
  return null;
}
export const siblings = (p: Picture, id: string): readonly string[] =>
  parentOf(p, id)?.children ?? p.root;

/** A layer and everything in it. */
export function within(p: Picture, id: string): string[] {
  const l = p.layers[id];
  if (!l) return [];
  return l.kind === "group" ? [id, ...l.children.flatMap((c) => within(p, c))] : [id];
}
export const allInOrder = (p: Picture): string[] => p.root.flatMap((id) => within(p, id));

export function withLayer<L extends Layer>(p: Picture, layer: L): Picture {
  return { ...p, layers: { ...p.layers, [layer.id]: layer } };
}
export function patchLayer(p: Picture, id: string, patch: Partial<Layer>): Picture {
  const now = p.layers[id];
  return now ? withLayer(p, { ...now, ...patch } as Layer) : p;
}

function withSiblings(p: Picture, parent: GroupLayer | null, list: string[]): Picture {
  return parent ? withLayer(p, { ...parent, children: list }) : { ...p, root: list };
}

/** Puts layers in above `above`, or on top of everything. */
export function insertLayer(p: Picture, layer: Layer, above?: string | null): Picture {
  const next = withLayer(p, layer);
  const parent = above ? parentOf(p, above) : null;
  const list = [...(above ? siblings(p, above) : p.root)];
  const at = above ? list.indexOf(above) + 1 : list.length;
  list.splice(at, 0, layer.id);
  return withSiblings(next, parent ? (next.layers[parent.id] as GroupLayer) : null, list);
}

export function removeLayer(p: Picture, id: string): Picture {
  const gone = new Set(within(p, id));
  if (!gone.size) return p;
  const parent = parentOf(p, id);
  const next = withSiblings(
    p,
    parent,
    siblings(p, id).filter((c) => c !== id),
  );
  return {
    ...next,
    layers: Object.fromEntries(Object.entries(next.layers).filter(([key]) => !gone.has(key))),
  };
}

/** Moves a layer into a group (null: the picture itself) at a place counted from the bottom. */
export function moveLayer(p: Picture, id: string, into: string | null, at: number): Picture {
  if (!p.layers[id] || (into && within(p, id).includes(into))) return p;
  if (into && p.layers[into]?.kind !== "group") return p;
  const from = parentOf(p, id);
  const list = [...siblings(p, id)];
  const was = list.indexOf(id);
  list.splice(was, 1);
  const out = withSiblings(p, from, list);
  const same = (from?.id ?? null) === into;
  const parent = into ? (out.layers[into] as GroupLayer) : null;
  const target = [...(parent?.children ?? out.root)];
  target.splice(Math.max(0, Math.min(target.length, same && was < at ? at - 1 : at)), 0, id);
  return withSiblings(out, parent, target);
}

export function duplicateLayer(p: Picture, id: string): { picture: Picture; id: string } {
  let layers = { ...p.layers };
  const copy = (from: string, top: boolean): string => {
    const l = p.layers[from] as Layer;
    const next = {
      ...l,
      id: layerId(),
      ...(top && { name: `${l.name} copy` }),
      ...(l.kind === "group" && { children: l.children.map((c) => copy(c, false)) }),
    } as Layer;
    layers = { ...layers, [next.id]: next };
    return next.id;
  };
  const made = copy(id, true);
  const list = [...siblings(p, id)];
  list.splice(list.indexOf(id) + 1, 0, made);
  return { picture: withSiblings({ ...p, layers }, parentOf(p, id), list), id: made };
}

export function groupLayers(p: Picture, ids: readonly string[], name: string) {
  const [first] = ids;
  if (!first) return null;
  const parent = parentOf(p, first);
  const list = siblings(p, first);
  const inside = list.filter((id) => ids.includes(id));
  const group = groupLayer(name, inside);
  const at = list.indexOf(inside.at(-1) as string);
  const rest = [...list.slice(0, at + 1), group.id, ...list.slice(at + 1)];
  return {
    picture: withSiblings(
      withLayer(p, group),
      parent,
      rest.filter((id) => !inside.includes(id)),
    ),
    id: group.id,
  };
}

export function ungroupLayer(p: Picture, id: string): Picture {
  const g = p.layers[id];
  if (g?.kind !== "group") return p;
  const parent = parentOf(p, id);
  const list = siblings(p, id).flatMap((c) => (c === id ? g.children : [c]));
  const { [id]: _, ...layers } = p.layers;
  return withSiblings({ ...p, layers }, parent, list);
}

/** Every surface of a picture, and of the pictures in it. */
export function* surfacesOf(p: Picture): Generator<Surface> {
  if (p.selection) yield p.selection;
  for (const l of Object.values(p.layers)) {
    if (l.mask) yield l.mask.surface;
    if (l.kind !== "pixels") continue;
    yield l.surface;
    if (l.source) yield l.source.drawn;
    if (l.source?.kind === "picture") yield* surfacesOf(l.source.picture);
  }
}

/** Bytes of all tiles that the pictures have in memory, each counted once. */
export function weigh(pictures: Iterable<Picture>, into = new Set<object>()): number {
  let sum = 0;
  const add = (s: Surface | null | undefined) => {
    for (const tile of s ? inMemory(s) : []) {
      if (into.has(tile)) continue;
      into.add(tile);
      sum += tile.byteLength + (fineOf(tile)?.byteLength ?? 0);
    }
  };
  for (const p of pictures) {
    add(p.selection);
    for (const l of Object.values(p.layers)) {
      if (into.has(l)) continue;
      into.add(l);
      if (l.kind === "pixels") {
        add(l.surface);
        if (l.source?.kind === "picture") sum += weigh([l.source.picture], into);
      }
      add(l.mask?.surface);
    }
  }
  return sum;
}
