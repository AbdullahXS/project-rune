/**
 * The file that keeps a picture's layers. Tiles equal to the original photograph are only named,
 * not stored, so a picture with adjustments alone takes a few kilobytes.
 *
 * Layout: eight letters, the length of the description, the description as JSON, then each stored
 * tile compressed on its own. Opened files are not trusted: every size is checked before anything
 * is unpacked.
 */
import { z } from "zod";
import { AdjustSchema } from "./adjust.ts";
import { MAX_PIXELS, MAX_SIDE, NESTED_DEEP } from "./editor.ts";
import { FilterSchema } from "./filters/index.ts";
import type { Space } from "./icc.ts";
import { BLEND_MODES, type Layer, type Picture } from "./model.ts";
import { type LayerSource, type Matrix, sourceOf, TextSpecSchema } from "./source.ts";
import {
  type Channels,
  fineOf,
  plainTile,
  type Surface,
  setFine,
  TILE,
  type Tile,
} from "./surface.ts";

const MAGIC = "RUNELAY1";
export const LAYERS_MIME = "application/vnd.rune.layers";
const MAX_HEADER = 64 * 1024 * 1024;
/** Unpacked pixels of one file. */
const MAX_BYTES = 1536 * 1024 * 1024;

const whole = z.number().int();
const SurfaceSchema = z.strictObject({
  channels: z.union([z.literal(1), z.literal(4)]),
  fill: z.union([z.literal(0), z.literal(255)]),
  /** Position and content by turns. Content: -1 the original's tile, below that an even value, else a stored tile. */
  tiles: z.array(whole.min(-257).max(2 ** 27)).max(200_000),
});
const at = whole.min(-1_000_000).max(1_000_000);
const base = {
  id: z.string().regex(/^[a-z0-9]{1,40}$/),
  name: z.string().max(200),
  visible: z.boolean(),
  opacity: z.number().min(0).max(1),
  clipped: z.boolean(),
  mask: z.strictObject({ surface: SurfaceSchema, x: at, y: at, on: z.boolean() }).nullable(),
};
const blend = z.enum(BLEND_MODES as [string, ...string[]]);
const part = z.number().min(-1e6).max(1e6);
const matrix = z.tuple([part, part, part, part, part, part]);
const SourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    matrix,
    text: TextSpecSchema,
    rough: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal("picture"),
    matrix,
    active: z.string().max(40),
    width: whole.min(1).max(MAX_SIDE),
    height: whole.min(1).max(MAX_SIDE),
    root: z.array(base.id).min(1).max(1000),
    // A layer again; what is in them is checked the same way.
    layers: z.lazy((): z.ZodType<unknown[]> => z.array(LayerSchema).max(1000)),
  }),
]);
const LayerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("pixels"),
    blend,
    surface: SurfaceSchema,
    x: at,
    y: at,
    filters: z.array(FilterSchema).max(20),
    source: SourceSchema.optional(),
  }),
  z.strictObject({ ...base, kind: z.literal("adjust"), blend, adjust: AdjustSchema }),
  z.strictObject({
    ...base,
    kind: z.literal("group"),
    blend: z.union([blend, z.literal("pass-through")]),
    children: z.array(base.id).max(1000),
  }),
]);
type StoredLayer = z.infer<typeof LayerSchema>;
const HeaderSchema = z.strictObject({
  version: z.literal(1),
  width: whole.min(1).max(MAX_SIDE),
  height: whole.min(1).max(MAX_SIDE),
  /** What the pixels mean. Absent in older files, whose pixels are sRGB. */
  space: z.literal("display-p3").optional(),
  active: z.string().max(40),
  root: z.array(base.id).max(1000),
  layers: z.array(LayerSchema).max(1000),
  /**
   * Compressed length of each stored tile and its number of channels, by turns. 16: four channels
   * of 16 bits.
   */
  stored: z.array(whole.min(0).max(1_000_000)).max(200_000),
});

async function through(
  data: Uint8Array,
  how: "deflate-raw" | "inflate",
  limit: number,
): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(
      (how === "inflate"
        ? new DecompressionStream("deflate-raw")
        : new CompressionStream("deflate-raw")) as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    );
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Too large");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

/** Each value as the step from the pixel before it; pictures get much smaller that way. */
function steps(tile: Tile, ch: Channels): Uint8Array {
  const out = new Uint8Array(tile.length);
  const plane = TILE * TILE;
  for (let c = 0; c < ch; c++) {
    let last = 0;
    for (let i = 0; i < plane; i++) {
      const v = tile[i * ch + c] as number;
      out[c * plane + i] = v - last;
      last = v;
    }
  }
  return out;
}
function unstep(data: Uint8Array, ch: Channels): Tile {
  const out = new Uint8ClampedArray(data.length);
  const plane = TILE * TILE;
  for (let c = 0; c < ch; c++) {
    let last = 0;
    for (let i = 0; i < plane; i++) {
      last = (last + (data[c * plane + i] as number)) & 255;
      out[i * ch + c] = last;
    }
  }
  return out;
}

/** 16 bits: the upper bytes of a channel, then the lower ones, each as steps. */
function stepsFine(values: Uint16Array): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  const plane = TILE * TILE;
  for (let c = 0; c < 4; c++) {
    let last = 0;
    const at = c * plane * 2;
    for (let i = 0; i < plane; i++) {
      const v = values[i * 4 + c] as number;
      const step = (v - last) & 0xffff;
      out[at + i] = step >> 8;
      out[at + plane + i] = step & 255;
      last = v;
    }
  }
  return out;
}
function unstepFine(data: Uint8Array): Tile {
  const plane = TILE * TILE;
  const fine = new Uint16Array(plane * 4);
  const tile = new Uint8ClampedArray(plane * 4);
  for (let c = 0; c < 4; c++) {
    let last = 0;
    const at = c * plane * 2;
    for (let i = 0; i < plane; i++) {
      last = (last + ((data[at + i] as number) << 8) + (data[at + plane + i] as number)) & 0xffff;
      fine[i * 4 + c] = last;
      tile[i * 4 + c] = last / 257;
    }
  }
  setFine(tile, fine);
  return tile;
}

export async function saveLayers(
  p: Picture,
  active: string,
  original: Surface | null,
  space: Space = "srgb",
): Promise<Blob> {
  const known = new Map<Tile, number>();
  if (original) for (const [key, tile] of original.tiles) known.set(tile, -1 - key);
  const stored: number[] = [];
  const parts: Uint8Array[] = [];
  const refs = new Map<Tile, number>();
  const pack = async (s: Surface) => {
    const tiles: number[] = [];
    for (const [key, tile] of s.tiles) {
      if (known.get(tile) === -1 - key) {
        tiles.push(key, -1);
        continue;
      }
      const first = tile[0] as number;
      if (s.channels === 1 && tile === plainTile(first)) {
        tiles.push(key, -2 - first);
        continue;
      }
      let ref = refs.get(tile);
      if (ref === undefined) {
        const fine = s.channels === 4 ? fineOf(tile) : undefined;
        const small = await through(
          fine ? stepsFine(fine) : steps(tile, s.channels),
          "deflate-raw",
          Number.POSITIVE_INFINITY,
        );
        ref = parts.length;
        refs.set(tile, ref);
        parts.push(small);
        stored.push(small.byteLength, fine ? 16 : s.channels);
      }
      tiles.push(key, ref);
    }
    return { channels: s.channels, fill: s.fill, tiles };
  };
  const packLayers = async (of: Picture): Promise<object[]> => {
    const layers: object[] = [];
    for (const l of Object.values(of.layers)) {
      const mask = l.mask && { ...l.mask, surface: await pack(l.mask.surface) };
      if (l.kind !== "pixels") {
        layers.push({ ...l, mask });
        continue;
      }
      const { placing: _, source: __, ...rest } = l;
      const source = sourceOf(l);
      layers.push({
        ...rest,
        mask,
        surface: await pack(l.surface),
        ...(source && { source: await packSource(source) }),
      });
    }
    return layers;
  };
  const packSource = async ({ drawn: _, ...s }: LayerSource): Promise<object> => {
    if (s.kind === "text") return s;
    const { picture: inner, ...rest } = s;
    const { width, height, root } = inner;
    return { ...rest, width, height, root, layers: await packLayers(inner) };
  };
  const layers = await packLayers(p);
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      width: p.width,
      height: p.height,
      ...(space !== "srgb" && { space }),
      active,
      root: p.root,
      layers,
      stored,
    }),
  );
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, header.byteLength, true);
  return new Blob([MAGIC, size, header, ...parts] as BlobPart[], { type: LAYERS_MIME });
}

export type OpenedLayers =
  { ok: true; picture: Picture; active: string } | { ok: false; message: string };
const DAMAGED = { ok: false, message: "The layers of this picture are damaged." } as const;

/** What the pixels of a layers file mean, without unpacking them. */
export async function spaceOf(file: Blob): Promise<Space> {
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const length = new DataView(head.buffer).getUint32(8, true);
    if (new TextDecoder().decode(head.subarray(0, 8)) !== MAGIC || length > MAX_HEADER)
      return "srgb";
    // It stands before the first list.
    const start = await file.slice(12, 12 + Math.min(length, 200)).text();
    return /^\{"version":1,"width":\d+,"height":\d+,"space":"display-p3"/.test(start)
      ? "display-p3"
      : "srgb";
  } catch {
    return "srgb";
  }
}

/** Never throws. `original` is the untouched photograph, for the tiles the file only names. */
export async function openLayers(file: Blob, original: Surface | null): Promise<OpenedLayers> {
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (new TextDecoder().decode(head.subarray(0, 8)) !== MAGIC) return DAMAGED;
    const length = new DataView(head.buffer).getUint32(8, true);
    if (length > MAX_HEADER || 12 + length > file.size) return DAMAGED;
    const parsed = HeaderSchema.safeParse(JSON.parse(await file.slice(12, 12 + length).text()));
    if (!parsed.success) return DAMAGED;
    const h = parsed.data;
    if (h.width * h.height > MAX_PIXELS || h.stored.length % 2) return DAMAGED;
    let bytes = 0;
    let end = 12 + length;
    const places: { from: number; to: number; ch: Channels | 16 }[] = [];
    for (let i = 0; i < h.stored.length; i += 2) {
      const ch = h.stored[i + 1];
      if (ch !== 1 && ch !== 4 && ch !== 16) return DAMAGED;
      bytes += TILE * TILE * (ch === 16 ? 12 : ch);
      places.push({ from: end, to: end + (h.stored[i] as number), ch });
      end += h.stored[i] as number;
    }
    if (end !== file.size) return DAMAGED;
    if (bytes > MAX_BYTES)
      return { ok: false, message: "This picture has more layers than fit into memory." };
    const tiles: Tile[] = [];
    // Read in stretches: one read per tile would be thousands of small ones.
    const STRETCH = 64;
    for (let i = 0; i < places.length; i += STRETCH) {
      const some = places.slice(i, i + STRETCH);
      const start = (some[0] as (typeof some)[0]).from;
      const data = new Uint8Array(
        await file.slice(start, (some.at(-1) as (typeof some)[0]).to).arrayBuffer(),
      );
      const made = await Promise.all(
        some.map(async ({ from, to, ch }) => {
          const want = TILE * TILE * (ch === 16 ? 8 : ch);
          const raw = await through(data.subarray(from - start, to - start), "inflate", want);
          if (raw.byteLength !== want) throw new Error("Wrong size");
          return ch === 16 ? unstepFine(raw) : unstep(raw, ch);
        }),
      );
      tiles.push(...made);
    }
    const unpack = (s: z.infer<typeof SurfaceSchema>): Surface => {
      const map = new Map<number, Tile>();
      for (let i = 0; i + 1 < s.tiles.length; i += 2) {
        const key = s.tiles[i] as number;
        const ref = s.tiles[i + 1] as number;
        const tile =
          ref === -1 ? original?.tiles.get(key) : ref < -1 ? plainTile(-2 - ref) : tiles[ref];
        if (!tile || key < 0 || tile.length !== TILE * TILE * s.channels)
          throw new Error("Missing tile");
        map.set(key, tile);
      }
      return { channels: s.channels, fill: s.fill, tiles: map };
    };
    let count = 0;
    const unpackPicture = (
      from: { width: number; height: number; root: string[]; active: string },
      list: StoredLayer[],
      deep: number,
    ): { picture: Picture; active: string } => {
      count += list.length;
      if (deep > NESTED_DEEP || count > 3000 || from.width * from.height > MAX_PIXELS)
        throw new Error("Too much");
      const layers: Record<string, Layer> = {};
      for (const l of list) {
        const mask = l.mask && { ...l.mask, surface: unpack(l.mask.surface) };
        if (mask && mask.surface.channels !== 1) throw new Error("Wrong mask");
        if (l.kind === "pixels") {
          const surface = unpack(l.surface);
          if (surface.channels !== 4) throw new Error("Wrong pixels");
          const { source: s, ...rest } = l;
          const source: LayerSource | null = !s
            ? null
            : s.kind === "text"
              ? ({ ...s, drawn: surface } as LayerSource)
              : {
                  kind: "picture",
                  matrix: s.matrix as Matrix,
                  drawn: surface,
                  ...unpackPicture(s, s.layers as StoredLayer[], deep + 1),
                };
          layers[l.id] = { ...rest, mask, surface, ...(source && { source }) } as Layer;
        } else layers[l.id] = { ...l, mask } as Layer;
      }
      // Every layer exactly once in the tree, which also rules out circles.
      const seen = new Set<string>();
      const walk = (ids: readonly string[], depth: number): boolean =>
        depth < 50 &&
        ids.every((id) => {
          const l = layers[id];
          if (!l || seen.has(id)) return false;
          seen.add(id);
          return l.kind !== "group" || walk(l.children, depth + 1);
        });
      if (!walk(from.root, 0) || seen.size !== list.length || !from.root.length)
        throw new Error("Not a tree");
      const { width, height, root, active } = from;
      return {
        active: layers[active] ? active : (root.at(-1) as string),
        picture: { width, height, layers, root, selection: null },
      };
    };
    return { ok: true, ...unpackPicture(h, h.layers, 0) };
  } catch {
    return DAMAGED;
  }
}
